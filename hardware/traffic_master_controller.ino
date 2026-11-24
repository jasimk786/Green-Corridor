#include <SPI.h>
#include <LoRa.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <WiFi.h>
#include <WebSocketsClient.h>
#include <ArduinoJson.h>

// =====================================================
// 1. WI-FI & BACKEND CONFIGURATION
// =====================================================
// IMPORTANT: If using a mobile hotspot, ensure Hotspot Band is set to 2.4 GHz
// (ESP32 does NOT support 5 GHz Wi-Fi)
const char* WIFI_SSID     = "Rohith";          // Wi-Fi / Hotspot name
const char* WIFI_PASSWORD = "1234567890";       // Wi-Fi password

// Backend host: Render production or local machine IP
// For local testing: e.g. "192.168.1.15", port 8000, USE_SSL = false
const char* BACKEND_HOST  = "green-corridor-zr3m.onrender.com";
const int   BACKEND_PORT  = 443;                       // 443 for wss://, 8000 for ws://
const char* WS_PATH       = "/ws/traffic-master";
const bool  USE_SSL       = true;                      // true for Render (wss://), false for local (ws://)

// Junction & Hardware Identity (matches MongoDB & TMC)
const char* JUNCTION_ID   = "001";
const char* DEVICE_ID     = "ESP32-MASTER-001";

// =====================================================
// 2. LORA PINS & FREQUENCY
// =====================================================
#define NSS 5
#define RST 2
#define DIO0 4
#define LORA_FREQ 433E6                                // 433.0 MHz

// =====================================================
// 3. BUZZER
// =====================================================
#define BUZZER 15

// =====================================================
// 4. UART TO SLAVE (CONTROLS SOUTH & WEST)
// MASTER TX = GPIO 16, MASTER RX = GPIO 17
// =====================================================
#define TXD2 16
#define RXD2 17

// =====================================================
// 5. OBJECTS
// =====================================================
HardwareSerial slave(2);
Adafruit_SSD1306 display(128, 64, &Wire, -1);
WebSocketsClient webSocket;

// =====================================================
// 6. MASTER SIGNALS (NORTH & EAST ON MASTER BOARD)
// sig[0] = NORTH
// sig[1] = EAST
// =====================================================
struct Signal {
  int R;
  int Y;
  int G;
  int B;
  String name;
};

Signal sig[2] = {
  {13, 12, 14, 27, "NORTH"},
  {26, 25, 33, 32, "EAST"}
};

// =====================================================
// 7. VARIABLES & TIMERS
// =====================================================
int direction = 0;              // 0=NORTH, 1=EAST, 2=SOUTH, 3=WEST
int state = 0;                  // 0=GREEN, 1=YELLOW, 2=RED
unsigned long timer = 0;
unsigned long lastHeartbeat = 0;
unsigned long lastOledUpdate = 0;
unsigned long lastSlaveSync = 0;
unsigned long lastEmergencySignalAt = 0;
unsigned long lastWifiRetry = 0;
int lastSentDir = -1;
int lastSentState = -1;
bool lastSentEm = false;
uint32_t sequenceNum = 0;

const unsigned long EMERGENCY_FAILSAFE_TIMEOUT_MS = 30000;

bool emergency = false;
int emergencyDir = -1;
bool isWsConnected = false;
bool loraAvailable = false;
bool wsInitialized = false;

// Forward declarations
void broadcastTelemetry(const char* triggerReason);
void setLight(int d, bool r, bool y, bool g, bool b);
void allRed();
void returnToNormal();
void buzzerOn();
void buzzerOff();
void sendSlave(int dir, int trafficState, bool em, bool force = false);
void initWebSocket();

// =====================================================
// HELPER FUNCTIONS
// =====================================================
String getDirName(int d) {
  if (d == 0) return "NORTH";
  if (d == 1) return "EAST";
  if (d == 2) return "SOUTH";
  if (d == 3) return "WEST";
  if (d == 4) return "NO GPS";
  return "UNKNOWN";
}

String getStateName(int s) {
  if (s == 0) return "GREEN";
  if (s == 1) return "YELLOW";
  if (s == 2) return "RED";
  return "UNKNOWN";
}

void setLight(int d, bool r, bool y, bool g, bool b) {
  if (d >= 0 && d < 2) {
    digitalWrite(sig[d].R, r ? HIGH : LOW);
    digitalWrite(sig[d].Y, y ? HIGH : LOW);
    digitalWrite(sig[d].G, g ? HIGH : LOW);
    digitalWrite(sig[d].B, b ? HIGH : LOW);
  }
}

void allRed() {
  setLight(0, true, false, false, false); // NORTH RED
  setLight(1, true, false, false, false); // EAST RED
}

void allRedBlue() {
  setLight(0, true, false, false, true);  // NORTH RED + BLUE
  setLight(1, true, false, false, true);  // EAST RED + BLUE
}

void buzzerOn() {
  digitalWrite(BUZZER, HIGH);
}

void buzzerOff() {
  digitalWrite(BUZZER, LOW);
}

void sendSlave(int dir, int trafficState, bool em, bool force) {
  unsigned long now = millis();
  if (!force && dir == lastSentDir && trafficState == lastSentState && em == lastSentEm && (now - lastSlaveSync < 500)) {
    return;
  }
  slave.print(dir);
  slave.print(",");
  slave.print(trafficState);
  slave.print(",");
  slave.println(em ? 1 : 0);
  lastSentDir = dir;
  lastSentState = trafficState;
  lastSentEm = em;
  lastSlaveSync = now;
}

// =====================================================
// REAL-TIME HARDWARE TELEMETRY BROADCASTER
// Reports verified physical pin feedback to Backend & Map
// =====================================================
void broadcastTelemetry(const char* triggerReason) {
  sequenceNum++;

  // 1. Read Actual Physical Logic Levels on Master Pins (North & East)
  bool n_red   = (digitalRead(sig[0].R) == HIGH);
  bool n_yel   = (digitalRead(sig[0].Y) == HIGH);
  bool n_grn   = (digitalRead(sig[0].G) == HIGH);
  bool n_blu   = (digitalRead(sig[0].B) == HIGH);

  bool e_red   = (digitalRead(sig[1].R) == HIGH);
  bool e_yel   = (digitalRead(sig[1].Y) == HIGH);
  bool e_grn   = (digitalRead(sig[1].G) == HIGH);
  bool e_blu   = (digitalRead(sig[1].B) == HIGH);

  // 2. Derive South & West states (driven via UART to Slave ESP32)
  bool s_red = true, s_yel = false, s_grn = false, s_blu = false;
  bool w_red = true, w_yel = false, w_grn = false, w_blu = false;

  if (emergency) {
    s_blu = true;
    w_blu = true;
    if (emergencyDir == 2) { s_red = false; s_grn = true; }
    if (emergencyDir == 3) { w_red = false; w_grn = true; }
  } else {
    if (direction == 2) { // SOUTH active
      s_red = (state == 2);
      s_yel = (state == 1);
      s_grn = (state == 0);
    } else if (direction == 3) { // WEST active
      w_red = (state == 2);
      w_yel = (state == 1);
      w_grn = (state == 0);
    }
  }

  // 3. Serialize JSON for WebSocket Ingestion to FastAPI Backend & MapLibre
  StaticJsonDocument<512> doc;
  doc["type"]               = "TELEMETRY";
  doc["junction_id"]        = JUNCTION_ID;
  doc["hardware_device_id"] = DEVICE_ID;
  doc["sequence_num"]       = sequenceNum;
  doc["direction"]          = direction;
  doc["state"]              = state;
  doc["emergency"]          = emergency;
  doc["emergency_direction"]= emergencyDir;
  doc["operating_mode"]     = emergency ? "EMERGENCY_PREEMPTION" : "NORMAL_CYCLE";
  doc["trigger"]            = triggerReason;

  JsonObject rep = doc.createNestedObject("reported_states");
  JsonObject n = rep.createNestedObject("north");
  n["red"] = n_red; n["yellow"] = n_yel; n["green"] = n_grn; n["blue"] = n_blu;

  JsonObject e = rep.createNestedObject("east");
  e["red"] = e_red; e["yellow"] = e_yel; e["green"] = e_grn; e["blue"] = e_blu;

  JsonObject s = rep.createNestedObject("south");
  s["red"] = s_red; s["yellow"] = s_yel; s["green"] = s_grn; s["blue"] = s_blu;

  JsonObject w = rep.createNestedObject("west");
  w["red"] = w_red; w["yellow"] = w_yel; w["green"] = w_grn; w["blue"] = w_blu;

  JsonObject health = doc.createNestedObject("device_health");
  health["rssi_dbm"]        = WiFi.isConnected() ? WiFi.RSSI() : -99;
  health["uptime_ms"]       = millis();
  health["free_heap_bytes"] = ESP.getFreeHeap();
  health["hardware_fault"]  = false;

  String jsonStr;
  serializeJson(doc, jsonStr);

  // Send over persistent WebSocket (Instant delivery to MapLibre via SSE)
  if (isWsConnected) {
    webSocket.sendTXT(jsonStr);
  }

  // 4. Also Broadcast via LoRa RA-02 (Local Radio Fail-Safe for Ambulances)
  if (loraAvailable) {
    char loraBuf[96];
    snprintf(loraBuf, sizeof(loraBuf), "!SIG,%s,%u,%s,N:%d%d%d%d,E:%d%d%d%d,S:%d%d%d%d,W:%d%d%d%d#",
      JUNCTION_ID,
      sequenceNum,
      emergency ? "EMG" : "NORM",
      n_red, n_yel, n_grn, n_blu,
      e_red, e_yel, e_grn, e_blu,
      s_red, s_yel, s_grn, s_blu,
      w_red, w_yel, w_grn, w_blu
    );
    LoRa.beginPacket();
    LoRa.print(loraBuf);
    LoRa.endPacket();
  }

  lastHeartbeat = millis();
}

// =====================================================
// NORMAL TRAFFIC SEQUENCE (DETERMINISTIC 4-WAY ROTATION)
// =====================================================
void normalSequence() {
  unsigned long now = millis();

  switch (state) {
    case 0: // GREEN
      allRed();
      if (direction == 0)      setLight(0, false, false, true, false); // NORTH GREEN
      else if (direction == 1) setLight(1, false, false, true, false); // EAST GREEN

      sendSlave(direction, 0, false);

      if (now - timer >= 5000) {
        state = 1;
        timer = now;
        broadcastTelemetry("STATE_CHANGE_YELLOW");
      }
      break;

    case 1: // YELLOW (SAFE TRANSITION)
      allRed();
      if (direction == 0)      setLight(0, false, true, false, false); // NORTH YELLOW
      else if (direction == 1) setLight(1, false, true, false, false); // EAST YELLOW

      sendSlave(direction, 1, false);

      if (now - timer >= 2000) {
        state = 2;
        timer = now;
        broadcastTelemetry("STATE_CHANGE_RED_CLEARANCE");
      }
      break;

    case 2: // ALL-RED CLEARANCE
      allRed();
      sendSlave(direction, 2, false);

      if (now - timer >= 1000) {
        direction = (direction + 1) % 4;
        state = 0;
        timer = now;
        broadcastTelemetry("STATE_CHANGE_GREEN");
      }
      break;
  }

  // Periodic heartbeat broadcast if state hasn't changed in 5 seconds
  if (now - lastHeartbeat >= 5000) {
    broadcastTelemetry("PERIODIC_HEARTBEAT");
  }

  // OLED Display (throttled to avoid saturating I2C every loop iteration)
  if (now - lastOledUpdate >= 300) {
    lastOledUpdate = now;
    display.clearDisplay();
    display.setCursor(0, 0);
    display.setTextSize(1);
    display.print("MODE: NORMAL | ");
    display.println(isWsConnected ? "WS:OK" : (WiFi.isConnected() ? "WS:--" : "NO-WIFI"));
    display.print("DIR: "); display.println(getDirName(direction));
    display.print("STATE: "); display.println(getStateName(state));
    display.print("SEQ: #"); display.print(sequenceNum);
    display.print(" | LoRa: "); display.println(loraAvailable ? "OK" : "FAIL");
    display.display();
  }
}

// =====================================================
// EMERGENCY MODE (SUPPORT FOR ALL 4 APPROACHES)
// =====================================================
void emergencyMode(int dir) {
  if (dir < 0 || dir > 3) dir = 0;
  bool wasEmergencySameDir = (emergency && emergencyDir == dir);
  emergency = true;
  emergencyDir = dir;
  lastEmergencySignalAt = millis();

  if (!wasEmergencySameDir) {
    Serial.print("🚨 EMERGENCY DIRECTION ACTIVATED: ");
    Serial.println(getDirName(dir));
  }

  // Default: RED + BLUE on all physical approaches
  allRedBlue();

  // Open requested direction: GREEN + BLUE
  if (dir == 0) {
    setLight(0, false, false, true, true);  // NORTH GREEN + BLUE
  } else if (dir == 1) {
    setLight(1, false, false, true, true);  // EAST GREEN + BLUE
  }

  // Tell Slave ESP32 for South & West (force immediate update on transition)
  sendSlave(dir, 0, true, !wasEmergencySameDir);

  // Turn Buzzer ON
  buzzerOn();

  // OLED Display
  if (!wasEmergencySameDir || (millis() - lastOledUpdate >= 300)) {
    lastOledUpdate = millis();
    display.clearDisplay();
    display.setCursor(0, 0);
    display.println("!!! EMERGENCY !!!");
    display.print("GREEN: ");
    display.println(getDirName(dir));
    display.println("OTHERS: RED + BLUE");
    display.println("BUZZER: ON (85dB)");
    display.display();
  }

  // Report physical output to software map when entering emergency or changed approach
  if (!wasEmergencySameDir) {
    broadcastTelemetry("EMERGENCY_ACTIVATED");
  }
}

void noGpsEmergencyMode() {
  bool alreadyActive = (emergency && emergencyDir == 4);
  emergency = true;
  emergencyDir = 4;
  lastEmergencySignalAt = millis();

  allRedBlue();
  sendSlave(4, 2, true, !alreadyActive);
  buzzerOn();

  if (!alreadyActive) {
    lastOledUpdate = millis();
    display.clearDisplay();
    display.setCursor(0, 0);
    display.println("!!! EMERGENCY !!!");
    display.println("NO GPS - ALL RED");
    display.display();
    Serial.println("NO GPS EMERGENCY");
    broadcastTelemetry("EMERGENCY_NO_GPS");
  }
}

void returnToNormal() {
  Serial.println("✅ RETURN TO NORMAL OPERATION");

  emergency = false;
  emergencyDir = -1;

  buzzerOff();
  allRed();

  direction = 0;
  state = 0;
  timer = millis();

  sendSlave(direction, state, false, true);

  lastOledUpdate = millis();
  display.clearDisplay();
  display.setCursor(0, 0);
  display.println("EMERGENCY CLEARED");
  display.println("NORMAL MODE ACTIVE");
  display.display();

  broadcastTelemetry("RETURN_TO_NORMAL");
}

// =====================================================
// 8. WEBSOCKET EVENT LISTENER (FASTAPI RENDER BI-DIRECTIONAL)
// =====================================================
void webSocketEvent(WStype_t type, uint8_t * payload, size_t length) {
  switch(type) {
    case WStype_DISCONNECTED:
      isWsConnected = false;
      Serial.println("[WS] Disconnected from backend!");
      break;

    case WStype_CONNECTED:
      isWsConnected = true;
      Serial.printf("[WS] Connected to backend: %s\n", WS_PATH);
      // Immediately send boot registration telemetry
      broadcastTelemetry("INITIAL_BOOT_ONLINE");
      break;

    case WStype_TEXT: {
      Serial.printf("[WS] Message from backend: %s\n", payload);

      StaticJsonDocument<384> doc;
      DeserializationError err = deserializeJson(doc, payload);
      if (err) {
        Serial.println("[WS] JSON parse error");
        return;
      }

      const char* msgType  = doc["type"] | "";
      const char* ambId    = doc["ambulance_id"] | "AMB001";
      bool isEmergency     = doc["emergency"] | false;
      int reqDirection     = doc["direction"] | 0; // 0=NORTH, 1=EAST, 2=SOUTH, 3=WEST
      if (reqDirection < 0 || reqDirection > 3) reqDirection = 0;

      // --- RECEIVED EMERGENCY COMMAND FROM DRIVER SOFTWARE ---
      if (strcmp(msgType, "EMERGENCY") == 0 && isEmergency) {
        emergencyMode(reqDirection);

        StaticJsonDocument<256> ack;
        ack["type"]         = "EMERGENCY_ACK";
        ack["ambulance_id"] = ambId;
        ack["junction_id"]  = JUNCTION_ID;
        ack["direction"]    = reqDirection;
        ack["status"]       = "EMERGENCY_ACTIVE";

        String ackStr;
        serializeJson(ack, ackStr);
        webSocket.sendTXT(ackStr);
        Serial.printf("[WS] Transmitted Physical ACK: %s\n", ackStr.c_str());
      }
      else if (strcmp(msgType, "EMERGENCY_CLEAR") == 0 || (strcmp(msgType, "EMERGENCY") == 0 && !isEmergency)) {
        returnToNormal();
      }
      break;
    }

    default:
      break;
  }
}

void initWebSocket() {
  if (USE_SSL) {
    webSocket.beginSSL(BACKEND_HOST, BACKEND_PORT, WS_PATH);
  } else {
    webSocket.begin(BACKEND_HOST, BACKEND_PORT, WS_PATH);
  }
  webSocket.onEvent(webSocketEvent);
  webSocket.setReconnectInterval(3000);
  wsInitialized = true;
}

// =====================================================
// 9. SETUP
// =====================================================
void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println("\n\n=== TRAFFIC MASTER CONTROLLER STARTING ===");

  // Initialize Signal Pins
  for (int i = 0; i < 2; i++) {
    pinMode(sig[i].R, OUTPUT);
    pinMode(sig[i].Y, OUTPUT);
    pinMode(sig[i].G, OUTPUT);
    pinMode(sig[i].B, OUTPUT);
  }

  // Buzzer
  pinMode(BUZZER, OUTPUT);
  buzzerOff();

  // UART to Slave ESP32 (South & West)
  slave.begin(115200, SERIAL_8N1, RXD2, TXD2);

  // OLED Display (Wire pins 21 SDA, 22 SCL)
  Wire.begin(21, 22);
  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println("OLED Init Failed");
  } else {
    display.clearDisplay();
    display.setTextColor(WHITE);
    display.setTextSize(1);
    display.setCursor(0, 0);
    display.println("GREEN CORRIDOR");
    display.println("BOOTING MASTER...");
    display.print("CONNECTING: ");
    display.println(WIFI_SSID);
    display.display();
  }

  // ===================================================
  // ROBUST WI-FI INITIALIZATION
  // ===================================================
  WiFi.persistent(false);             // Don't save transient Wi-Fi to flash
  WiFi.disconnect(true);              // Disconnect any lingering connection
  delay(200);
  WiFi.mode(WIFI_STA);                // Explicit Station Mode
  WiFi.setAutoReconnect(true);

  Serial.printf("[WiFi] Attempting connection to SSID: '%s'\n", WIFI_SSID);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  // Extended connection window: up to 30 seconds (60 * 500ms)
  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 60) {
    delay(500);
    Serial.print(".");
    attempts++;

    // Optional quick dot progress on OLED
    if (attempts % 10 == 0) {
      display.print(".");
      display.display();
    }
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("\n[WiFi] Connected successfully!\n");
    Serial.printf("[WiFi] IP Address : %s\n", WiFi.localIP().toString().c_str());
    Serial.printf("[WiFi] Signal (RSSI): %d dBm\n", WiFi.RSSI());
    initWebSocket();
  } else {
    Serial.printf("\n[WiFi] Connection FAILED. Status Code: %d\n", WiFi.status());
    switch (WiFi.status()) {
      case WL_NO_SSID_AVAIL:
        Serial.println(" -> ERROR: SSID not found! Ensure hotspot is ON and set to 2.4 GHz band.");
        break;
      case WL_CONNECT_FAILED:
        Serial.println(" -> ERROR: Password incorrect!");
        break;
      case WL_DISCONNECTED:
        Serial.println(" -> ERROR: Disconnected/Timed out while handshaking.");
        break;
      default:
        Serial.println(" -> ERROR: Wi-Fi unavailable.");
        break;
    }
    Serial.println("[WiFi] Entering LoRa autonomous fail-safe mode.");
  }

  // Initialize LoRa RA-02 (Local Radio Fail-Safe with clean hardware reset)
  pinMode(RST, OUTPUT);
  digitalWrite(RST, LOW);
  delay(10);
  digitalWrite(RST, HIGH);
  delay(10);

  SPI.begin(18, 19, 23, NSS);
  LoRa.setPins(NSS, RST, DIO0);
  if (!LoRa.begin(LORA_FREQ)) {
    Serial.println("LoRa FAIL");
    loraAvailable = false;
  } else {
    Serial.println("LoRa OK (433MHz)");
    loraAvailable = true;
  }

  allRed();
  timer = millis();
  sendSlave(direction, state, false, true);
  broadcastTelemetry("BOOT_ALL_RED");
}

// =====================================================
// 10. MAIN LOOP
// =====================================================
void loop() {
  // 1. Maintain WebSocket loop if connected
  if (WiFi.isConnected()) {
    if (!wsInitialized) {
      initWebSocket();
    }
    webSocket.loop();
  } else {
    isWsConnected = false;
    // Non-blocking Wi-Fi auto-reconnection attempt every 15 seconds
    if (millis() - lastWifiRetry >= 15000) {
      lastWifiRetry = millis();
      Serial.println("[WiFi] Reconnecting in background...");
      WiFi.reconnect();
    }
  }

  // 2. Traffic Light Cycle / Emergency Logic
  if (!emergency) {
    normalSequence();
  } else {
    // Keep Slave UART link alive & fail-safe recover if emergency times out
    sendSlave(emergencyDir, emergencyDir == 4 ? 2 : 0, true, false);
    if (millis() - lastHeartbeat >= 5000) {
      broadcastTelemetry("EMERGENCY_HEARTBEAT");
    }
    if (millis() - lastEmergencySignalAt >= EMERGENCY_FAILSAFE_TIMEOUT_MS) {
      Serial.println("⚠️ Emergency fail-safe timeout reached — restoring normal cycle");
      returnToNormal();
    }
  }

  // 3. LoRa Ingestion (Ambulance Radio Override)
  if (loraAvailable) {
    int packet = LoRa.parsePacket();
    if (packet) {
      String data = "";
      while (LoRa.available()) {
        data += (char)LoRa.read();
      }
      data.trim();
      Serial.print("LoRa Received: ");
      Serial.println(data);

      if (data == "NORMAL") {
        returnToNormal();
      } else if (data == "EMG,NOGPS") {
        noGpsEmergencyMode();
      } else if (data.startsWith("EMG,")) {
        int commaIndex = data.indexOf(',');
        String value = data.substring(commaIndex + 1);
        int dir = value.toInt();
        if (dir >= 0 && dir <= 3) {
          emergencyMode(dir);
        }
      }
    }
  }
}
