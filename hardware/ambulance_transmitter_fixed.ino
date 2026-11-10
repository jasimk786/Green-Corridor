/*
 * AMBULANCE TRANSMITTER UNIT - ENHANCED WITH WEB CONTROL (FIXED)
 * ESP32 + LoRa + OLED + GPS + LEDs + Button + WiFi
 * 
 * Sends position via LoRa to traffic signal, and optionally
 * sends location to a web server for tracking. Displays
 * traffic signal online status on OLED.
 * 
 * FIXES APPLIED:
 * - Fixed WiFi reconnection logic bug
 * - Fixed GPS parsing comma check (was too strict)
 * - Added proper HTTP status code handling
 * - Improved memory management for JSON
 * - Added webConnected state synchronization
 * - Reduced String allocations to prevent heap fragmentation
 */

#include <SPI.h>
#include <LoRa.h>
#include <Wire.h> 
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <WebServer.h>  // HTTP server to receive commands from backend

// ============ WiFi Credentials ============
const char* ssid = "iPhone";           // <-- UPDATE: Your WiFi SSID
const char* password = "123456789";    // <-- UPDATE: Your WiFi Password

// ============ Backend Server URL ============
// Option 1: Local IP (when on same network)
// const char* serverUrl = "http://172.20.10.2:8000/api/emergency/ambulance/update";

// Option 2: ngrok URL (for remote access)
// const char* ngrokUrl = "https://your-subdomain.ngrok-free.app";
// String serverUrl = String(ngrokUrl) + "/api/emergency/ambulance/update";

// Currently using local IP - UPDATE THIS to your laptop's IP!
const char* serverUrl = "http://172.20.10.2:8000/api/emergency/ambulance/update";

// Traffic signal IP (for status check) - UPDATE THIS!
const char* trafficSignalIP = "http://172.20.10.9";

// Web status
bool trafficSignalOnline = false;
bool webConnected = false;
unsigned long lastWebCheck = 0;
unsigned long lastWiFiReconnectAttempt = 0;  // FIX: Separate timer for WiFi reconnection
const long WEB_CHECK_INTERVAL = 30000; // 30 seconds
const long WIFI_RECONNECT_INTERVAL = 60000; // 60 seconds between reconnect attempts

// ============ Pin Definitions ============
#define LORA_CS    5
#define LORA_RST   14
#define LORA_DIO0  2
#define LORA_SCK   18
#define LORA_MOSI  23
#define LORA_MISO  19

#define OLED_SDA   21
#define OLED_SCL   22
#define OLED_ADDR  0x3C
#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64

#define GPS_RX     16
#define GPS_TX     17

#define POWER_LED  4
#define EMERGENCY_LED 15
#define EMERGENCY_BUTTON 13

// ============ Objects ============
Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);
HardwareSerial GPS_Serial(2); // UART2 for GPS
WebServer server(80);  // HTTP server for receiving commands from backend/frontend

// ============ Position & State ============
float ambulance_lat = 0.0;        // 0.0 until GPS fix acquired
float ambulance_lon = 0.0;
float ambulance_speed = 0.0;
int ambulance_heading = 0;
bool gps_fix = false;
unsigned long last_fix_time = 0;
const unsigned long GPS_TIMEOUT = 5000;

// Simulated movement (fallback)
float simulated_x = 50.0;
float simulated_y = 50.0;

bool emergency_mode = false;
int packet_counter = 0;

// Timing
unsigned long last_transmit = 0;
unsigned long last_gps_read = 0;
unsigned long last_display_update = 0;
unsigned long last_simulated_move = 0;
const int TRANSMIT_INTERVAL = 500;
const int GPS_READ_INTERVAL = 200;
const int DISPLAY_INTERVAL = 200;
const int MOVE_INTERVAL = 100;

// FIX: Pre-allocated buffer for JSON to reduce heap fragmentation
char jsonBuffer[256];

// ============ Setup ============
void setup() {
  Serial.begin(115200);
  Serial.println(F("\n=== AMBULANCE TRANSMITTER UNIT ENHANCED (FIXED) ==="));

  pinMode(POWER_LED, OUTPUT);
  pinMode(EMERGENCY_LED, OUTPUT);
  pinMode(EMERGENCY_BUTTON, INPUT_PULLUP);
  digitalWrite(POWER_LED, HIGH);

  initOLED();
  initLoRa();
  initGPS();
  connectToWiFi();
  
  // Start HTTP server for receiving commands from backend/frontend
  if (webConnected) {
    setupHttpServer();
  }

  display.clearDisplay();
  display.setCursor(0, 0);
  display.println(F("Ambulance Ready"));
  display.println(F("----------------"));
  display.println(F("LoRa: OK"));
  display.println(F("GPS: DETECTING..."));
  display.print(F("WiFi: "));
  display.println(webConnected ? F("CONNECTED") : F("OFFLINE"));
  if (webConnected) {
    display.print(F("IP: "));
    display.println(WiFi.localIP());
  }
  display.println(F("Press button or"));
  display.println(F("use web control!"));
  display.display();
}

// ============ Initialisation Functions ============
void initOLED() {
  Wire.begin(OLED_SDA, OLED_SCL);
  if (!display.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR)) {
    Serial.println(F("OLED init failed"));
    for (;;);
  }
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.println(F("OLED OK"));
  display.display();
  delay(500);
}

void initLoRa() {
  SPI.begin(LORA_SCK, LORA_MISO, LORA_MOSI, LORA_CS);
  LoRa.setPins(LORA_CS, LORA_RST, LORA_DIO0);

  Serial.print(F("LoRa init... "));
  if (!LoRa.begin(525E6)) {
    Serial.println(F("FAILED"));
    displayMessage(F("LoRa FAILED!"), F("Check wiring"), 0);
    while (1);
  }
  LoRa.setSpreadingFactor(12);
  LoRa.setSignalBandwidth(125E3);
  LoRa.setCodingRate4(5);
  LoRa.setTxPower(20);
  Serial.println(F("OK"));
  displayMessage(F("LoRa OK"), F("525MHz"), 500);
}

void initGPS() {
  GPS_Serial.begin(9600, SERIAL_8N1, GPS_RX, GPS_TX);
  Serial.println(F("GPS serial started"));
}

void displayMessage(const __FlashStringHelper* line1, const __FlashStringHelper* line2, int delay_ms) {
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(1);
  display.setCursor(0, 20);
  display.println(line1);
  display.setCursor(0, 35);
  display.println(line2);
  display.display();
  if (delay_ms > 0) delay(delay_ms);
}

// ============ WiFi Functions ============
void connectToWiFi() {
  Serial.print(F("Connecting to WiFi"));
  WiFi.mode(WIFI_STA);  // FIX: Explicitly set station mode
  WiFi.begin(ssid, password);
  
  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 20) {
    delay(500);
    Serial.print(F("."));
    attempts++;
  }
  
  if (WiFi.status() == WL_CONNECTED) {
    webConnected = true;
    Serial.println(F("\nWiFi Connected!"));
    Serial.print(F("IP: "));
    Serial.println(WiFi.localIP());
  } else {
    webConnected = false;
    Serial.println(F("\nWiFi Failed - continuing with LoRa only"));
  }
  
  lastWiFiReconnectAttempt = millis();  // FIX: Track reconnect attempt time
}

void updateWiFiStatus() {
  // FIX: Keep webConnected in sync with actual WiFi status
  webConnected = (WiFi.status() == WL_CONNECTED);
}

void checkTrafficSignalStatus() {
  updateWiFiStatus();
  
  if (!webConnected) {
    trafficSignalOnline = false;
    return;
  }
  
  HTTPClient http;
  String url = String(trafficSignalIP) + "/status";
  http.begin(url);
  http.setTimeout(2000);
  
  int httpCode = http.GET();
  
  // FIX: Check for successful HTTP codes (200-299)
  if (httpCode >= 200 && httpCode < 300) {
    trafficSignalOnline = true;
    Serial.println(F("Traffic Signal Online"));
  } else {
    trafficSignalOnline = false;
    if (httpCode < 0) {
      Serial.print(F("Traffic Signal Check Failed: "));
      Serial.println(http.errorToString(httpCode));
    } else {
      Serial.print(F("Traffic Signal Offline (HTTP "));
      Serial.print(httpCode);
      Serial.println(F(")"));
    }
  }
  http.end();
}

void sendLocationToWebsite() {
  updateWiFiStatus();
  
  if (!webConnected) return;
  
  HTTPClient http;
  http.begin(serverUrl);
  http.addHeader("Content-Type", "application/json");
  http.setTimeout(3000);  // FIX: Add timeout for POST
  
  // FIX: Use pre-allocated buffer instead of String concatenation
  // This prevents heap fragmentation from repeated String operations
  uint64_t deviceId = ESP.getEfuseMac();
  
  if (gps_fix) {
    snprintf(jsonBuffer, sizeof(jsonBuffer),
      "{\"id\":\"%llu\",\"emergency\":%s,\"gps_fix\":true,\"lat\":%.6f,\"lon\":%.6f,\"speed\":%.1f,\"heading\":%d}",
      deviceId,
      emergency_mode ? "true" : "false",
      ambulance_lat,
      ambulance_lon,
      ambulance_speed,
      ambulance_heading
    );
  } else {
    snprintf(jsonBuffer, sizeof(jsonBuffer),
      "{\"id\":\"%llu\",\"emergency\":%s,\"gps_fix\":false,\"x\":%.1f,\"y\":%.1f,\"speed\":0,\"heading\":0}",
      deviceId,
      emergency_mode ? "true" : "false",
      simulated_x,
      simulated_y
    );
  }
  
  int httpCode = http.POST(jsonBuffer);
  
  // FIX: Check for successful HTTP codes (200-299)
  if (httpCode >= 200 && httpCode < 300) {
    Serial.println(F("Location sent to website"));
  } else {
    if (httpCode < 0) {
      Serial.print(F("Failed to send location: "));
      Serial.println(http.errorToString(httpCode));
    } else {
      Serial.print(F("Server error (HTTP "));
      Serial.print(httpCode);
      Serial.println(F(")"));
    }
  }
  
  http.end();
}

// ============ GPS Parsing ============
void readGPS() {
  while (GPS_Serial.available()) {
    String line = GPS_Serial.readStringUntil('\n');
    if (line.startsWith("$GPRMC")) {
      parseRMC(line);
    }
  }

  if (gps_fix && (millis() - last_fix_time > GPS_TIMEOUT)) {
    gps_fix = false;
    Serial.println(F("GPS fix lost - using simulation"));
  }
}

void parseRMC(String rmc) {
  int commas[13];
  int c = 0;
  int len = rmc.length();
  
  for (int i = 0; i < len && c < 13; i++) {
    if (rmc.charAt(i) == ',') {
      commas[c++] = i;
    }
  }
  
  // FIX: Only need 9 commas for the fields we're parsing
  // GPRMC format: $GPRMC,time,status,lat,N/S,lon,E/W,speed,track,...
  // Commas needed: 0(time),1(status),2(lat),3(N/S),4(lon),5(E/W),6(speed),7(track),8(date)
  if (c < 9) {
    return;
  }

  // Check status field - 'A' means valid fix, 'V' means void/invalid
  if (commas[1] + 1 >= len || rmc.charAt(commas[1] + 1) != 'A') {
    return;
  }

  String latStr = rmc.substring(commas[2] + 1, commas[3]);
  String latDir = rmc.substring(commas[3] + 1, commas[4]);
  String lonStr = rmc.substring(commas[4] + 1, commas[5]);
  String lonDir = rmc.substring(commas[5] + 1, commas[6]);
  String speedStr = rmc.substring(commas[6] + 1, commas[7]);
  String headingStr = rmc.substring(commas[7] + 1, commas[8]);

  if (latStr.length() > 4 && lonStr.length() > 4) {
    ambulance_lat = convertNMEAToDecimal(latStr, latDir);
    ambulance_lon = convertNMEAToDecimal(lonStr, lonDir);
    ambulance_speed = speedStr.toFloat();
    ambulance_heading = headingStr.toInt();

    gps_fix = true;
    last_fix_time = millis();
    
    // Debug output for GPS coordinates
    Serial.print(F("GPS: "));
    Serial.print(ambulance_lat, 6);
    Serial.print(F(", "));
    Serial.println(ambulance_lon, 6);
  }
}

float convertNMEAToDecimal(String nmea, String dir) {
  if (nmea.length() < 5) return 0.0;
  float raw = nmea.toFloat();
  int deg = (int)(raw / 100);
  float minutes = raw - (deg * 100);
  float decimal = deg + (minutes / 60.0);
  if (dir == "S" || dir == "W") decimal = -decimal;
  return decimal;
}

// ============ Simulated Movement ============
void simulateMovement() {
  static float angle = 0;
  angle += 0.1;
  if (angle > 2 * PI) angle = 0;

  if (emergency_mode) {
    simulated_x = 50 + 30 * cos(angle);
    simulated_y = 50 + 30 * sin(angle);
  } else {
    simulated_x = 50 + 20 * cos(angle * 0.7);
    simulated_y = 50 + 20 * sin(angle * 0.7);
  }

  // Clamp values to valid range
  simulated_x = constrain(simulated_x, 0, 100);
  simulated_y = constrain(simulated_y, 0, 100);
}

// ============ LoRa Transmit ============
void transmitData() {
  LoRa.beginPacket();
  LoRa.print("!AMB,");
  LoRa.print(ESP.getEfuseMac());
  LoRa.print(",");
  LoRa.print(emergency_mode ? 1 : 0);
  LoRa.print(",");

  if (gps_fix) {
    LoRa.print(String(ambulance_lat, 6));
    LoRa.print(",");
    LoRa.print(String(ambulance_lon, 6));
    LoRa.print(",");
  } else {
    LoRa.print(String(simulated_x, 2));
    LoRa.print(",");
    LoRa.print(String(simulated_y, 2));
    LoRa.print(",");
  }

  LoRa.print(String(ambulance_speed, 1));
  LoRa.print(",");
  LoRa.print(ambulance_heading);
  LoRa.print(",");
  LoRa.print(packet_counter++);
  LoRa.print("#");
  LoRa.endPacket();

  if (emergency_mode) {
    digitalWrite(EMERGENCY_LED, !digitalRead(EMERGENCY_LED));
  } else {
    digitalWrite(EMERGENCY_LED, LOW);
  }
}

// ============ Display Update ============
void updateDisplay() {
  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.print(F("AMBULANCE "));
  display.println(emergency_mode ? F("[EMERG]") : F("[OK]"));
  display.println(F("----------------"));

  display.print(F("GPS: "));
  if (gps_fix) display.println(F("FIX"));
  else if (last_fix_time > 0) display.println(F("NO FIX"));
  else display.println(F("SIM"));

  display.print(F("WEB: "));
  if (webConnected) {
    display.println(trafficSignalOnline ? F("ONLINE") : F("SIGNAL?"));
  } else {
    display.println(F("OFFLINE"));
  }

  if (gps_fix) {
    display.print(F("LAT: "));
    display.println(String(ambulance_lat, 4));
    display.print(F("LON: "));
    display.println(String(ambulance_lon, 4));
  } else {
    display.print(F("X: "));
    display.print(String(simulated_x, 1));
    display.print(F("m Y: "));
    display.println(String(simulated_y, 1));
  }

  if (ambulance_speed > 0.01) {
    display.print(F("SPD: "));
    display.print(String(ambulance_speed, 1));
    display.print(F("kt HDG: "));
    display.println(ambulance_heading);
  }

  display.print(F("PKT: "));
  display.println(packet_counter);
  display.display();
}

// ============================================================================
// SHARED EMERGENCY MODE FUNCTION
// Called by BOTH physical button AND HTTP command from website
// ============================================================================

// Source tracking - shows how emergency was triggered
String lastTriggerSource = "Button";

void setEmergencyMode(bool activate, String source = "Button") {
  if (emergency_mode == activate) {
    Serial.print(F("Emergency mode already "));
    Serial.println(activate ? F("ON") : F("OFF"));
    return;
  }
  
  emergency_mode = activate;
  lastTriggerSource = source;
  
  Serial.print(F("Emergency mode: "));
  Serial.print(emergency_mode ? F("ON") : F("OFF"));
  Serial.print(F(" (via "));
  Serial.print(source);
  Serial.println(F(")"));

  // Show status on OLED with trigger source
  display.clearDisplay();
  display.setTextSize(2);
  display.setCursor(0, 10);
  display.println(emergency_mode ? F("EMERGENCY") : F("NORMAL"));
  display.setTextSize(1);
  display.setCursor(0, 40);
  if (emergency_mode) {
    display.print(F("Via: "));
    display.println(source);
  } else {
    display.println(F("Mode Deactivated"));
  }
  display.display();
  delay(500);
}

void toggleEmergencyMode(String source = "Button") {
  setEmergencyMode(!emergency_mode, source);
}

// ============================================================================
// HTTP SERVER HANDLERS - Receive commands from backend/frontend
// ============================================================================

void handleEmergencyOn() {
  setEmergencyMode(true, "Website");
  server.send(200, "text/plain", "Emergency mode ACTIVATED via Website");
  Serial.println(F("[HTTP] Emergency ON command received from website"));
}

void handleEmergencyOff() {
  setEmergencyMode(false, "Website");
  server.send(200, "text/plain", "Emergency mode DEACTIVATED via Website");
  Serial.println(F("[HTTP] Emergency OFF command received from website"));
}

// NEW: POST endpoint that accepts JSON {emergency: bool, source: string}
void handleEmergencyTrigger() {
  if (server.hasArg("plain")) {
    String body = server.arg("plain");
    Serial.print(F("[HTTP] Trigger request: "));
    Serial.println(body);
    
    // Simple JSON parsing (avoiding ArduinoJson for memory)
    bool activate = body.indexOf("\"emergency\":true") >= 0 || body.indexOf("\"emergency\": true") >= 0;
    String source = "Website";
    
    // Check if source is specified
    if (body.indexOf("\"source\":") >= 0) {
      int start = body.indexOf("\"source\":\"") + 10;
      int end = body.indexOf("\"", start);
      if (start > 9 && end > start) {
        source = body.substring(start, end);
      }
    }
    
    setEmergencyMode(activate, source);
    
    String response = "{\"success\":true,\"emergency\":";
    response += emergency_mode ? "true" : "false";
    response += ",\"source\":\"";
    response += source;
    response += "\"}";
    
    server.send(200, "application/json", response);
  } else {
    server.send(400, "application/json", "{\"success\":false,\"message\":\"Missing JSON body\"}");
  }
}

void handleStatus() {
  String status = "{\"emergency\":";
  status += emergency_mode ? "true" : "false";
  status += ",\"gps_fix\":";
  status += gps_fix ? "true" : "false";
  status += ",\"wifi\":true";
  status += ",\"source\":\"";
  status += lastTriggerSource;
  status += "\",\"ip\":\"";
  status += WiFi.localIP().toString();
  status += "\"}";
  server.send(200, "application/json", status);
}

void handleRoot() {
  String html = "<!DOCTYPE html><html><head><meta name='viewport' content='width=device-width'>";
  html += "<style>body{font-family:Arial;text-align:center;padding:20px;}";
  html += ".btn{padding:20px 40px;font-size:18px;margin:10px;border:none;border-radius:8px;cursor:pointer;}";
  html += ".on{background:#dc2626;color:white;}.off{background:#16a34a;color:white;}</style></head>";
  html += "<body><h1>Ambulance ESP32</h1>";
  html += "<p>Emergency Mode: <b style='color:";
  html += emergency_mode ? "red'>ON" : "green'>OFF";
  html += "</b></p>";
  html += "<p>Last Trigger: <b>" + lastTriggerSource + "</b></p>";
  html += "<p>IP: " + WiFi.localIP().toString() + "</p>";
  html += "<a href='/emergency/on'><button class='btn on'>🚨 EMERGENCY ON</button></a><br>";
  html += "<a href='/emergency/off'><button class='btn off'>✅ EMERGENCY OFF</button></a>";
  html += "</body></html>";
  server.send(200, "text/html", html);
}

void setupHttpServer() {
  server.on("/", handleRoot);
  server.on("/emergency/on", HTTP_GET, handleEmergencyOn);
  server.on("/emergency/off", HTTP_GET, handleEmergencyOff);
  server.on("/emergency/trigger", HTTP_POST, handleEmergencyTrigger);  // NEW: POST endpoint
  server.on("/status", HTTP_GET, handleStatus);
  server.begin();
  Serial.println(F("HTTP server started on port 80"));
  Serial.print(F("IP Address: "));
  Serial.println(WiFi.localIP());
  Serial.println(F("Endpoints:"));
  Serial.println(F("  GET  /emergency/on     - Activate emergency"));
  Serial.println(F("  GET  /emergency/off    - Deactivate emergency"));
  Serial.println(F("  POST /emergency/trigger - JSON trigger {emergency:bool,source:string}"));
  Serial.println(F("  GET  /status           - Get current status"));
}

// ============ Physical Button Handler ============
void checkButton() {
  static bool last_button_state = HIGH;
  static unsigned long last_debounce_time = 0;
  const unsigned long DEBOUNCE_DELAY = 50;  // FIX: Add debounce
  
  bool button_state = digitalRead(EMERGENCY_BUTTON);

  // FIX: Add debounce to prevent multiple triggers
  if (button_state != last_button_state) {
    last_debounce_time = millis();
  }
  
  if ((millis() - last_debounce_time) > DEBOUNCE_DELAY) {
    static bool stable_button_state = HIGH;
    
    if (button_state != stable_button_state) {
      stable_button_state = button_state;
      
      if (stable_button_state == LOW) {
        // Physical button pressed - toggle emergency using shared function
        toggleEmergencyMode("Button");
      }
    }
  }
  
  last_button_state = button_state;
}

// ============ Main Loop ============
void loop() {
  unsigned long now = millis();

  // Handle incoming HTTP requests from backend/frontend
  if (webConnected) {
    server.handleClient();
  }

  checkButton();

  // Read GPS data
  if (now - last_gps_read >= GPS_READ_INTERVAL) {
    readGPS();
    last_gps_read = now;
  }

  // Simulated movement when GPS is unavailable
  if (!gps_fix && (now - last_simulated_move >= MOVE_INTERVAL)) {
    simulateMovement();
    last_simulated_move = now;
  }

  // Transmit data via LoRa and optionally via WiFi
  if (now - last_transmit >= TRANSMIT_INTERVAL) {
    transmitData();
    if (webConnected) {
      sendLocationToWebsite();
    }
    last_transmit = now;
  }

  // FIX: Separate WiFi reconnection logic from traffic signal check
  if (now - lastWebCheck >= WEB_CHECK_INTERVAL) {
    updateWiFiStatus();  // Sync webConnected state
    
    if (webConnected) {
      checkTrafficSignalStatus();
    }
    lastWebCheck = now;
  }
  
  // FIX: Independent WiFi reconnection attempt timer
  if (!webConnected && (now - lastWiFiReconnectAttempt >= WIFI_RECONNECT_INTERVAL)) {
    Serial.println(F("Attempting WiFi reconnection..."));
    connectToWiFi();
    // Restart HTTP server if WiFi reconnects
    if (webConnected) {
      setupHttpServer();
    }
    // lastWiFiReconnectAttempt is updated inside connectToWiFi()
  }

  // Update OLED display
  if (now - last_display_update >= DISPLAY_INTERVAL) {
    updateDisplay();
    last_display_update = now;
  }
}
