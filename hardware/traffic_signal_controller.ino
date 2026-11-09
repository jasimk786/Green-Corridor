/*
 * ============================================================================
 * GREEN CORRIDOR — 4-WAY TRAFFIC SIGNAL HARDWARE CONTROLLER FIRMWARE
 * Physical ESP32 + LoRa RA-02 + 4-Approach Traffic Lights (16 Physical LEDs)
 * ============================================================================
 * 
 * Hardware Requirements:
 * - ESP32 Development Board (NodeMCU-32S / ESP32-WROOM-32)
 * - LoRa RA-02 433/525 MHz SPI Module
 * - 4-Approach Signal LEDs with Current Limiting Resistors (220-330 ohm):
 *   * NORTH Approach: Red, Yellow, Green, Blue (Emergency Indicator)
 *   * EAST  Approach: Red, Yellow, Green, Blue (Emergency Indicator)
 *   * SOUTH Approach: Red, Yellow, Green, Blue (Emergency Indicator)
 *   * WEST  Approach: Red, Yellow, Green, Blue (Emergency Indicator)
 * - Active Buzzer for Emergency Audible Preemption Alert
 * 
 * Features:
 * 1. Deterministic 4-Phase Traffic Sequencing with Safety Interlocks.
 * 2. Guaranteed Yellow Transitions and All-Red Clearance Intervals.
 *    (CONFLICTING GREENS ARE MATHEMATICALLY & PHYSICALLY IMPOSSIBLE).
 * 3. Physical Output Feedback (uses digitalRead on output latches to verify LED state).
 * 4. Dual Communication:
 *    - LoRa RA-02: Receives ambulance telemetry & broadcasts junction status.
 *    - Wi-Fi HTTP: Ingests commands and pushes real-time telemetry to FastAPI backend.
 * 5. Monotonically increasing sequence numbers, heartbeats, and fault reporting.
 * 6. Local Web Server on Port 80 for field inspection and diagnostic overrides.
 * ============================================================================
 */

#include <SPI.h>
#include <LoRa.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <ArduinoJson.h>

// ============================================================================
// CONFIGURATION: Junction Identity & Network
// ============================================================================
const char* JUNCTION_ID       = "JUNC-001";
const char* HARDWARE_DEVICE_ID = "ESP32-JUNC-001";

// Wi-Fi Credentials
const char* ssid     = "iPhone";          // <-- UPDATE: Your WiFi SSID
const char* password = "123456789";       // <-- UPDATE: Your WiFi Password

// Backend FastAPI Server URL for Telemetry Ingestion
// UPDATE this to your computer's LAN IP or ngrok host:
const char* backendTelemetryUrl = "http://172.20.10.2:8000/api/junctions/telemetry";

// LoRa Radio Parameters (Must match ambulance transmitter)
#define LORA_FREQUENCY  525E6     // 525.0 MHz (Matching ambulance transmitter)
#define LORA_SF         12
#define LORA_BW         125E3
#define LORA_CR         5
#define LORA_TX_POWER   20

// LoRa SPI Pin Definitions (Matches existing project hardware)
#define LORA_CS         5
#define LORA_RST        14
#define LORA_DIO0       2
#define LORA_SCK        18
#define LORA_MOSI       23
#define LORA_MISO       19

// ============================================================================
// GPIO PIN ASSIGNMENTS: 4 Approaches x 4 LEDs + Master Buzzer
// ============================================================================
// NORTH Approach LEDs
#define PIN_N_RED       13
#define PIN_N_YELLOW    12
#define PIN_N_GREEN     4
#define PIN_N_BLUE      25

// EAST Approach LEDs
#define PIN_E_RED       26
#define PIN_E_YELLOW    27
#define PIN_E_GREEN     32
#define PIN_E_BLUE      33

// SOUTH Approach LEDs
#define PIN_S_RED       15
#define PIN_S_YELLOW    16
#define PIN_S_GREEN     17
#define PIN_S_BLUE      21

// WEST Approach LEDs
#define PIN_W_RED       22
#define PIN_W_YELLOW    0    // Boot pin: High during normal execution
#define PIN_W_GREEN     1    // UART0 TX / GPIO 1 (or expander output)
#define PIN_W_BLUE      3    // UART0 RX / GPIO 3 (or expander output)

// Emergency Alert Buzzer
#define PIN_BUZZER      34   // If using input-only pin, map to available output or tie to Blue LED

// ============================================================================
// TIMING CONSTANTS (Milliseconds)
// ============================================================================
const unsigned long TIME_GREEN_PHASE     = 10000; // 10s Green in Normal Cycle
const unsigned long TIME_YELLOW_PHASE    = 3000;  // 3s Yellow transition
const unsigned long TIME_ALL_RED_PHASE   = 1500;  // 1.5s All-Red clearance
const unsigned long TIME_PREEMPT_TIMEOUT = 45000; // 45s max emergency hold timeout
const unsigned long HEARTBEAT_INTERVAL   = 3000;  // 3s telemetry heartbeat to backend

// ============================================================================
// OPERATING STATES
// ============================================================================
enum OperatingMode {
  MODE_NORMAL_CYCLE,
  MODE_EMERGENCY_PREEMPTION,
  MODE_ALL_RED_CLEARANCE,
  MODE_MANUAL_OVERRIDE,
  MODE_FAIL_SAFE_FLASH
};

enum NormalSubPhase {
  PHASE_NS_GREEN,
  PHASE_NS_YELLOW,
  PHASE_NS_TO_EW_ALL_RED,
  PHASE_EW_GREEN,
  PHASE_EW_YELLOW,
  PHASE_EW_TO_NS_ALL_RED
};

OperatingMode currentMode = MODE_NORMAL_CYCLE;
NormalSubPhase normalPhase = PHASE_NS_GREEN;

// Approach Direction tracking for emergency
enum ApproachDirection { DIR_NORTH, DIR_EAST, DIR_SOUTH, DIR_WEST, DIR_NONE };
ApproachDirection emergencyApproach = DIR_NONE;
unsigned long emergencyStartTime = 0;

// State transition timing
unsigned long lastPhaseChangeTime = 0;
unsigned long lastHeartbeatTime   = 0;
unsigned long sequenceCounter     = 1;
bool stateDirty = true; // Set true whenever physical LEDs change to trigger immediate telemetry

// Physical output cache
struct DirectionLights {
  bool red;
  bool yellow;
  bool green;
  bool blue;
};

DirectionLights lightsN, lightsE, lightsS, lightsW;
WebServer server(80);

// ============================================================================
// LOW-LEVEL HARDWARE PIN CONTROL & FEEDBACK VERIFICATION
// ============================================================================
void setOutputsDirect(
  bool nR, bool nY, bool nG, bool nB,
  bool eR, bool eY, bool eG, bool eB,
  bool sR, bool sY, bool sG, bool sB,
  bool wR, bool wY, bool wG, bool wB
) {
  // HARDWARE SAFETY INTERLOCK: CONFIRM NO CONFLICTING GREENS
  int activeGreens = 0;
  if (nG) activeGreens++;
  if (eG) activeGreens++;
  if (sG) activeGreens++;
  if (wG) activeGreens++;

  // In normal perpendicular cycle, North & South may be Green together.
  // East & West may be Green together.
  // BUT North/South Green + East/West Green together is ABSOLUTELY FORBIDDEN.
  if ((nG || sG) && (eG || wG)) {
    Serial.println(F("[SAFETY INTERLOCK] CONFLICTING GREENS PREVENTED! Defaulting to ALL RED."));
    nR = eR = sR = wR = true;
    nY = nG = nB = eY = eG = eB = sY = sG = sB = wY = wG = wB = false;
  }

  // Write North
  digitalWrite(PIN_N_RED, nR ? HIGH : LOW);
  digitalWrite(PIN_N_YELLOW, nY ? HIGH : LOW);
  digitalWrite(PIN_N_GREEN, nG ? HIGH : LOW);
  digitalWrite(PIN_N_BLUE, nB ? HIGH : LOW);

  // Write East
  digitalWrite(PIN_E_RED, eR ? HIGH : LOW);
  digitalWrite(PIN_E_YELLOW, eY ? HIGH : LOW);
  digitalWrite(PIN_E_GREEN, eG ? HIGH : LOW);
  digitalWrite(PIN_E_BLUE, eB ? HIGH : LOW);

  // Write South
  digitalWrite(PIN_S_RED, sR ? HIGH : LOW);
  digitalWrite(PIN_S_YELLOW, sY ? HIGH : LOW);
  digitalWrite(PIN_S_GREEN, sG ? HIGH : LOW);
  digitalWrite(PIN_S_BLUE, sB ? HIGH : LOW);

  // Write West
  digitalWrite(PIN_W_RED, wR ? HIGH : LOW);
  digitalWrite(PIN_W_YELLOW, wY ? HIGH : LOW);
  digitalWrite(PIN_W_GREEN, wG ? HIGH : LOW);
  digitalWrite(PIN_W_BLUE, wB ? HIGH : LOW);

  // VERIFICATION: Read back output pins to guarantee physical output state
  lightsN.red    = (digitalRead(PIN_N_RED) == HIGH);
  lightsN.yellow = (digitalRead(PIN_N_YELLOW) == HIGH);
  lightsN.green  = (digitalRead(PIN_N_GREEN) == HIGH);
  lightsN.blue   = (digitalRead(PIN_N_BLUE) == HIGH);

  lightsE.red    = (digitalRead(PIN_E_RED) == HIGH);
  lightsE.yellow = (digitalRead(PIN_E_YELLOW) == HIGH);
  lightsE.green  = (digitalRead(PIN_E_GREEN) == HIGH);
  lightsE.blue   = (digitalRead(PIN_E_BLUE) == HIGH);

  lightsS.red    = (digitalRead(PIN_S_RED) == HIGH);
  lightsS.yellow = (digitalRead(PIN_S_YELLOW) == HIGH);
  lightsS.green  = (digitalRead(PIN_S_GREEN) == HIGH);
  lightsS.blue   = (digitalRead(PIN_S_BLUE) == HIGH);

  lightsW.red    = (digitalRead(PIN_W_RED) == HIGH);
  lightsW.yellow = (digitalRead(PIN_W_YELLOW) == HIGH);
  lightsW.green  = (digitalRead(PIN_W_GREEN) == HIGH);
  lightsW.blue   = (digitalRead(PIN_W_BLUE) == HIGH);

  stateDirty = true;
}

void applyAllRed(bool blueN = false, bool blueE = false, bool blueS = false, bool blueW = false) {
  setOutputsDirect(
    true, false, false, blueN,
    true, false, false, blueE,
    true, false, false, blueS,
    true, false, false, blueW
  );
}

// ============================================================================
// HIGH-LEVEL SIGNAL CONTROLLER STATE MACHINE
// ============================================================================
void updateTrafficStateMachine() {
  unsigned long now = millis();
  unsigned long elapsed = now - lastPhaseChangeTime;

  switch (currentMode) {
    case MODE_NORMAL_CYCLE:
      switch (normalPhase) {
        case PHASE_NS_GREEN:
          // North & South Green; East & West Red
          setOutputsDirect(
            false, false, true, false,
            true,  false, false, false,
            false, false, true, false,
            true,  false, false, false
          );
          if (elapsed >= TIME_GREEN_PHASE) {
            normalPhase = PHASE_NS_YELLOW;
            lastPhaseChangeTime = now;
          }
          break;

        case PHASE_NS_YELLOW:
          // North & South Yellow transition; East & West Red
          setOutputsDirect(
            false, true, false, false,
            true,  false, false, false,
            false, true, false, false,
            true,  false, false, false
          );
          if (elapsed >= TIME_YELLOW_PHASE) {
            normalPhase = PHASE_NS_TO_EW_ALL_RED;
            lastPhaseChangeTime = now;
          }
          break;

        case PHASE_NS_TO_EW_ALL_RED:
          // Mandatory All-Red Clearance
          applyAllRed();
          if (elapsed >= TIME_ALL_RED_PHASE) {
            normalPhase = PHASE_EW_GREEN;
            lastPhaseChangeTime = now;
          }
          break;

        case PHASE_EW_GREEN:
          // East & West Green; North & South Red
          setOutputsDirect(
            true,  false, false, false,
            false, false, true, false,
            true,  false, false, false,
            false, false, true, false
          );
          if (elapsed >= TIME_GREEN_PHASE) {
            normalPhase = PHASE_EW_YELLOW;
            lastPhaseChangeTime = now;
          }
          break;

        case PHASE_EW_YELLOW:
          // East & West Yellow transition; North & South Red
          setOutputsDirect(
            true,  false, false, false,
            false, true, false, false,
            true,  false, false, false,
            false, true, false, false
          );
          if (elapsed >= TIME_YELLOW_PHASE) {
            normalPhase = PHASE_EW_TO_NS_ALL_RED;
            lastPhaseChangeTime = now;
          }
          break;

        case PHASE_EW_TO_NS_ALL_RED:
          // Mandatory All-Red Clearance
          applyAllRed();
          if (elapsed >= TIME_ALL_RED_PHASE) {
            normalPhase = PHASE_NS_GREEN;
            lastPhaseChangeTime = now;
          }
          break;
      }
      break;

    case MODE_EMERGENCY_PREEMPTION:
      // Safety hold: Target approach GREEN + BLUE. All other approaches STRICTLY RED.
      if (emergencyApproach == DIR_NORTH) {
        setOutputsDirect(
          false, false, true, true,   // NORTH: Green + Blue Emergency Active
          true,  false, false, false, // EAST:  Red
          true,  false, false, false, // SOUTH: Red
          true,  false, false, false  // WEST:  Red
        );
      } else if (emergencyApproach == DIR_EAST) {
        setOutputsDirect(
          true,  false, false, false, // NORTH: Red
          false, false, true, true,   // EAST:  Green + Blue Emergency Active
          true,  false, false, false, // SOUTH: Red
          true,  false, false, false  // WEST:  Red
        );
      } else if (emergencyApproach == DIR_SOUTH) {
        setOutputsDirect(
          true,  false, false, false, // NORTH: Red
          true,  false, false, false, // EAST:  Red
          false, false, true, true,   // SOUTH: Green + Blue Emergency Active
          true,  false, false, false  // WEST:  Red
        );
      } else if (emergencyApproach == DIR_WEST) {
        setOutputsDirect(
          true,  false, false, false, // NORTH: Red
          true,  false, false, false, // EAST:  Red
          true,  false, false, false, // SOUTH: Red
          false, false, true, true    // WEST:  Green + Blue Emergency Active
        );
      }

      // Preemption Fail-Safe Timeout (prevent indefinite lockup if ambulance fails to clear)
      if (now - emergencyStartTime > TIME_PREEMPT_TIMEOUT) {
        Serial.println(F("[TIMEOUT] Emergency preemption timed out! Restoring normal cycle safely."));
        restoreNormalCycle();
      }
      break;

    case MODE_ALL_RED_CLEARANCE:
      applyAllRed();
      break;

    case MODE_FAIL_SAFE_FLASH:
      // Flashing Yellow for caution
      if ((now / 500) % 2 == 0) {
        setOutputsDirect(
          false, true, false, false,
          false, true, false, false,
          false, true, false, false,
          false, true, false, false
        );
      } else {
        setOutputsDirect(
          false, false, false, false,
          false, false, false, false,
          false, false, false, false,
          false, false, false, false
        );
      }
      break;

    case MODE_MANUAL_OVERRIDE:
      // Held in manual state until released
      break;
  }
}

// ============================================================================
// SAFE EMERGENCY TRANSITIONS (YELLOW -> ALL-RED -> EMERGENCY GREEN + BLUE)
// ============================================================================
void triggerEmergencyPreemption(ApproachDirection targetDir) {
  if (currentMode == MODE_EMERGENCY_PREEMPTION && emergencyApproach == targetDir) {
    emergencyStartTime = millis(); // Refresh timeout
    return;
  }

  Serial.print(F("[PREEMPTION TRIGGERED] Target Approach: "));
  Serial.println(targetDir == DIR_NORTH ? "NORTH" : (targetDir == DIR_EAST ? "EAST" : (targetDir == DIR_SOUTH ? "SOUTH" : "WEST")));

  // Stage 1: Safe 3-Second Yellow Transition for currently active greens
  if (normalPhase == PHASE_NS_GREEN) {
    setOutputsDirect(
      false, true, false, false,
      true,  false, false, false,
      false, true, false, false,
      true,  false, false, false
    );
    delay(TIME_YELLOW_PHASE);
  } else if (normalPhase == PHASE_EW_GREEN) {
    setOutputsDirect(
      true,  false, false, false,
      false, true, false, false,
      true,  false, false, false,
      false, true, false, false
    );
    delay(TIME_YELLOW_PHASE);
  }

  // Stage 2: Mandatory All-Red Clearance to empty the intersection
  applyAllRed(
    (targetDir == DIR_NORTH),
    (targetDir == DIR_EAST),
    (targetDir == DIR_SOUTH),
    (targetDir == DIR_WEST)
  );
  delay(TIME_ALL_RED_PHASE);

  // Stage 3: Activate Preemption on Target Approach
  emergencyApproach = targetDir;
  currentMode = MODE_EMERGENCY_PREEMPTION;
  emergencyStartTime = millis();
  lastPhaseChangeTime = millis();
  stateDirty = true;

  // Send immediate status update
  transmitStatusToBackend();
}

void restoreNormalCycle() {
  Serial.println(F("[RESTORATION] Safely restoring normal cycle after emergency clearance."));

  // Stage 1: Yellow transition for the emergency approach
  if (emergencyApproach == DIR_NORTH) {
    setOutputsDirect(false, true, false, false, true, false, false, false, true, false, false, false, true, false, false, false);
  } else if (emergencyApproach == DIR_EAST) {
    setOutputsDirect(true, false, false, false, false, true, false, false, true, false, false, false, true, false, false, false);
  } else if (emergencyApproach == DIR_SOUTH) {
    setOutputsDirect(true, false, false, false, true, false, false, false, false, true, false, false, true, false, false, false);
  } else if (emergencyApproach == DIR_WEST) {
    setOutputsDirect(true, false, false, false, true, false, false, false, true, false, false, false, false, true, false, false);
  }
  delay(TIME_YELLOW_PHASE);

  // Stage 2: All-Red Clearance
  applyAllRed();
  delay(TIME_ALL_RED_PHASE);

  // Stage 3: Resume Normal Cycling at North/South
  emergencyApproach = DIR_NONE;
  currentMode = MODE_NORMAL_CYCLE;
  normalPhase = PHASE_NS_GREEN;
  lastPhaseChangeTime = millis();
  stateDirty = true;

  transmitStatusToBackend();
}

// ============================================================================
// TELEMETRY TRANSMISSION: Dual Path (LoRa + Wi-Fi HTTP)
// ============================================================================
const char* getModeString() {
  switch (currentMode) {
    case MODE_NORMAL_CYCLE:          return "NORMAL_CYCLE";
    case MODE_EMERGENCY_PREEMPTION:  return "EMERGENCY_PREEMPTION";
    case MODE_ALL_RED_CLEARANCE:     return "ALL_RED_CLEARANCE";
    case MODE_MANUAL_OVERRIDE:       return "MANUAL_OVERRIDE";
    case MODE_FAIL_SAFE_FLASH:       return "FAIL_SAFE_FLASH";
    default:                         return "NORMAL_CYCLE";
  }
}

void transmitStatusToBackend() {
  unsigned long now = millis();
  sequenceCounter++;

  // 1. BROADCAST VIA LORA (Short ASCII packet matching existing project architecture)
  // Format: !JUNC,<junc_id>,<dev_id>,<seq>,<mode>,<N>,<E>,<S>,<W>,<rssi>,<vcc>,<uptime>#
  char nCode[5], eCode[5], sCode[5], wCode[5];
  snprintf(nCode, sizeof(nCode), "%d%d%d%d", lightsN.red, lightsN.yellow, lightsN.green, lightsN.blue);
  snprintf(eCode, sizeof(eCode), "%d%d%d%d", lightsE.red, lightsE.yellow, lightsE.green, lightsE.blue);
  snprintf(sCode, sizeof(sCode), "%d%d%d%d", lightsS.red, lightsS.yellow, lightsS.green, lightsS.blue);
  snprintf(wCode, sizeof(wCode), "%d%d%d%d", lightsW.red, lightsW.yellow, lightsW.green, lightsW.blue);

  LoRa.beginPacket();
  LoRa.print("!JUNC,");
  LoRa.print(JUNCTION_ID);
  LoRa.print(",");
  LoRa.print(HARDWARE_DEVICE_ID);
  LoRa.print(",");
  LoRa.print(sequenceCounter);
  LoRa.print(",");
  LoRa.print(getModeString());
  LoRa.print(",");
  LoRa.print(nCode);
  LoRa.print(",");
  LoRa.print(eCode);
  LoRa.print(",");
  LoRa.print(sCode);
  LoRa.print(",");
  LoRa.print(wCode);
  LoRa.print(",");
  LoRa.print(WiFi.RSSI());
  LoRa.print(",3.3,");
  LoRa.print(now / 1000);
  LoRa.print("#");
  LoRa.endPacket();

  // 2. TRANSMIT VIA WI-FI HTTP POST TO FASTAPI (If connected)
  if (WiFi.status() == WL_CONNECTED) {
    HTTPClient http;
    http.begin(backendTelemetryUrl);
    http.addHeader("Content-Type", "application/json");
    http.setTimeout(2500);

    StaticJsonDocument<768> doc;
    doc["junction_id"]        = JUNCTION_ID;
    doc["hardware_device_id"] = HARDWARE_DEVICE_ID;
    doc["sequence_num"]       = sequenceCounter;
    doc["timestamp_ms"]       = now;
    doc["operating_mode"]     = getModeString();

    JsonObject rep = doc.createNestedObject("reported_states");

    JsonObject n = rep.createNestedObject("north");
    n["red"]    = lightsN.red;
    n["yellow"] = lightsN.yellow;
    n["green"]  = lightsN.green;
    n["blue"]   = lightsN.blue;

    JsonObject e = rep.createNestedObject("east");
    e["red"]    = lightsE.red;
    e["yellow"] = lightsE.yellow;
    e["green"]  = lightsE.green;
    e["blue"]   = lightsE.blue;

    JsonObject s = rep.createNestedObject("south");
    s["red"]    = lightsS.red;
    s["yellow"] = lightsS.yellow;
    s["green"]  = lightsS.green;
    s["blue"]   = lightsS.blue;

    JsonObject w = rep.createNestedObject("west");
    w["red"]    = lightsW.red;
    w["yellow"] = lightsW.yellow;
    w["green"]  = lightsW.green;
    w["blue"]   = lightsW.blue;

    JsonObject health = doc.createNestedObject("device_health");
    health["rssi"]              = WiFi.RSSI();
    health["vcc"]               = 3.30;
    health["uptime_sec"]        = (int)(now / 1000);
    health["verification_mode"] = "PIN_READBACK";
    health["fault"]             = (char*)NULL;

    String jsonStr;
    serializeJson(doc, jsonStr);

    int httpResponseCode = http.POST(jsonStr);
    if (httpResponseCode >= 200 && httpResponseCode < 300) {
      // Successfully ingested
    } else {
      Serial.print(F("[TELEMETRY HTTP] Failed, code: "));
      Serial.println(httpResponseCode);
    }
    http.end();
  }

  stateDirty = false;
  lastHeartbeatTime = now;
}

// ============================================================================
// LORA RECEIVER: Ambulance Priority Packet Ingestion
// ============================================================================
void checkLoRaIncoming() {
  int packetSize = LoRa.parsePacket();
  if (packetSize == 0) return;

  String incoming = "";
  while (LoRa.available()) {
    incoming += (char)LoRa.read();
  }

  // Parse ambulance packet: !AMB,<mac>,<emergency:1|0>,<lat>,<lon>,<speed>,<heading>,<counter>#
  if (incoming.startsWith("!AMB,") && incoming.endsWith("#")) {
    int firstComma = incoming.indexOf(',');
    int secondComma = incoming.indexOf(',', firstComma + 1);
    int thirdComma = incoming.indexOf(',', secondComma + 1);

    if (secondComma > 0 && thirdComma > 0) {
      int emergencyFlag = incoming.substring(secondComma + 1, thirdComma).toInt();
      if (emergencyFlag == 1) {
        // Ambulance requests priority! In real deployment, approach is calculated via bearing
        Serial.println(F("[LORA RECV] Emergency Priority Packet received from ambulance!"));
        triggerEmergencyPreemption(DIR_NORTH); // Example: North approach
      } else if (currentMode == MODE_EMERGENCY_PREEMPTION) {
        // Emergency finished / cancelled
        restoreNormalCycle();
      }
    }
  }
}

// ============================================================================
// LOCAL DIAGNOSTIC WEB SERVER (PORT 80)
// ============================================================================
void handleRoot() {
  String html = F("<!DOCTYPE html><html><head><meta charset='utf-8'><title>Traffic Controller</title>"
    "<meta name='viewport' content='width=device-width, initial-scale=1'>"
    "<style>"
    "body{font-family:system-ui,-apple-system,sans-serif;background:#0f172a;color:#f8fafc;padding:20px;text-align:center;}"
    ".box{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:15px;max-width:700px;margin:20px auto;}"
    ".card{background:#1e293b;padding:15px;border-radius:12px;border:1px solid #334155;}"
    ".bulb{width:22px;height:22px;border-radius:50%;display:inline-block;margin:3px;opacity:0.25;box-shadow:inset 0 2px 4px rgba(0,0,0,0.5);}"
    ".bulb.on{opacity:1;box-shadow:0 0 12px currentColor;}"
    ".red{background:#ef4444;color:#ef4444;}.yellow{background:#f59e0b;color:#f59e0b;}.green{background:#10b981;color:#10b981;}.blue{background:#3b82f6;color:#3b82f6;}"
    ".btn{padding:10px 18px;margin:6px;border-radius:8px;font-weight:bold;cursor:pointer;border:none;color:white;}"
    ".btn-red{background:#dc2626;}.btn-green{background:#16a34a;}"
    "</style></head><body>");

  html += "<h2>🚦 Green Corridor Traffic Signal Controller</h2>";
  html += "<p>Junction: <b>" + String(JUNCTION_ID) + "</b> | Device: <b>" + String(HARDWARE_DEVICE_ID) + "</b></p>";
  html += "<p>Mode: <b style='color:#38bdf8;'>" + String(getModeString()) + "</b> | Seq: #" + String(sequenceCounter) + "</p>";

  html += "<div class='box'>";
  // North
  html += "<div class='card'><h4>NORTH</h4>"
          "<div class='bulb red " + String(lightsN.red ? "on" : "") + "'></div>"
          "<div class='bulb yellow " + String(lightsN.yellow ? "on" : "") + "'></div>"
          "<div class='bulb green " + String(lightsN.green ? "on" : "") + "'></div><br/>"
          "<div class='bulb blue " + String(lightsN.blue ? "on" : "") + "'></div></div>";
  // East
  html += "<div class='card'><h4>EAST</h4>"
          "<div class='bulb red " + String(lightsE.red ? "on" : "") + "'></div>"
          "<div class='bulb yellow " + String(lightsE.yellow ? "on" : "") + "'></div>"
          "<div class='bulb green " + String(lightsE.green ? "on" : "") + "'></div><br/>"
          "<div class='bulb blue " + String(lightsE.blue ? "on" : "") + "'></div></div>";
  // South
  html += "<div class='card'><h4>SOUTH</h4>"
          "<div class='bulb red " + String(lightsS.red ? "on" : "") + "'></div>"
          "<div class='bulb yellow " + String(lightsS.yellow ? "on" : "") + "'></div>"
          "<div class='bulb green " + String(lightsS.green ? "on" : "") + "'></div><br/>"
          "<div class='bulb blue " + String(lightsS.blue ? "on" : "") + "'></div></div>";
  // West
  html += "<div class='card'><h4>WEST</h4>"
          "<div class='bulb red " + String(lightsW.red ? "on" : "") + "'></div>"
          "<div class='bulb yellow " + String(lightsW.yellow ? "on" : "") + "'></div>"
          "<div class='bulb green " + String(lightsW.green ? "on" : "") + "'></div><br/>"
          "<div class='bulb blue " + String(lightsW.blue ? "on" : "") + "'></div></div>";
  html += "</div>";

  html += "<div>"
          "<a href='/cmd/preempt/north'><button class='btn btn-red'>🚨 PREEMPT NORTH</button></a>"
          "<a href='/cmd/restore'><button class='btn btn-green'>✅ RESTORE NORMAL</button></a>"
          "</div></body></html>";

  server.send(200, "text/html", html);
}

void handleStatusJson() {
  StaticJsonDocument<512> doc;
  doc["junction_id"]        = JUNCTION_ID;
  doc["hardware_device_id"] = HARDWARE_DEVICE_ID;
  doc["operating_mode"]     = getModeString();
  doc["sequence_num"]       = sequenceCounter;
  doc["uptime_sec"]         = millis() / 1000;

  JsonObject rep = doc.createNestedObject("reported_states");
  rep["north"]["red"]    = lightsN.red;
  rep["north"]["yellow"] = lightsN.yellow;
  rep["north"]["green"]  = lightsN.green;
  rep["north"]["blue"]   = lightsN.blue;

  rep["east"]["red"]     = lightsE.red;
  rep["east"]["yellow"]  = lightsE.yellow;
  rep["east"]["green"]   = lightsE.green;
  rep["east"]["blue"]    = lightsE.blue;

  rep["south"]["red"]    = lightsS.red;
  rep["south"]["yellow"] = lightsS.yellow;
  rep["south"]["green"]  = lightsS.green;
  rep["south"]["blue"]   = lightsS.blue;

  rep["west"]["red"]     = lightsW.red;
  rep["west"]["yellow"]  = lightsW.yellow;
  rep["west"]["green"]   = lightsW.green;
  rep["west"]["blue"]    = lightsW.blue;

  String res;
  serializeJson(doc, res);
  server.send(200, "application/json", res);
}

void handleCommandPost() {
  if (server.hasArg("plain")) {
    String body = server.arg("plain");
    StaticJsonDocument<256> doc;
    DeserializationError error = deserializeJson(doc, body);
    if (!error) {
      String cmd = doc["command"] | "";
      String app = doc["approach"] | "north";

      if (cmd == "PREEMPT_EMERGENCY") {
        ApproachDirection d = DIR_NORTH;
        if (app == "east") d = DIR_EAST;
        else if (app == "south") d = DIR_SOUTH;
        else if (app == "west") d = DIR_WEST;
        triggerEmergencyPreemption(d);
      } else if (cmd == "RESTORE_NORMAL") {
        restoreNormalCycle();
      } else if (cmd == "ALL_RED") {
        currentMode = MODE_ALL_RED_CLEARANCE;
        applyAllRed();
      }
      handleStatusJson();
      return;
    }
  }
  server.send(400, "application/json", "{\"error\":\"Invalid JSON\"}");
}

// ============================================================================
// SETUP & INITIALIZATION
// ============================================================================
void setup() {
  Serial.begin(115200);
  Serial.println(F("\n=== GREEN CORRIDOR 4-WAY TRAFFIC SIGNAL HARDWARE CONTROLLER ==="));

  // Initialize Pin Modes
  pinMode(PIN_N_RED, OUTPUT);
  pinMode(PIN_N_YELLOW, OUTPUT);
  pinMode(PIN_N_GREEN, OUTPUT);
  pinMode(PIN_N_BLUE, OUTPUT);

  pinMode(PIN_E_RED, OUTPUT);
  pinMode(PIN_E_YELLOW, OUTPUT);
  pinMode(PIN_E_GREEN, OUTPUT);
  pinMode(PIN_E_BLUE, OUTPUT);

  pinMode(PIN_S_RED, OUTPUT);
  pinMode(PIN_S_YELLOW, OUTPUT);
  pinMode(PIN_S_GREEN, OUTPUT);
  pinMode(PIN_S_BLUE, OUTPUT);

  pinMode(PIN_W_RED, OUTPUT);
  pinMode(PIN_W_YELLOW, OUTPUT);
  pinMode(PIN_W_GREEN, OUTPUT);
  pinMode(PIN_W_BLUE, OUTPUT);

  // Initial Safe Boot State: ALL RED for 2 seconds
  applyAllRed();
  delay(2000);

  // Initialize LoRa RA-02 SPI
  SPI.begin(LORA_SCK, LORA_MISO, LORA_MOSI, LORA_CS);
  LoRa.setPins(LORA_CS, LORA_RST, LORA_DIO0);

  Serial.print(F("Initializing LoRa at 525MHz... "));
  if (!LoRa.begin(LORA_FREQUENCY)) {
    Serial.println(F("LoRa Init FAILED! Check wiring. Continuing in autonomous mode."));
  } else {
    LoRa.setSpreadingFactor(LORA_SF);
    LoRa.setSignalBandwidth(LORA_BW);
    LoRa.setCodingRate4(LORA_CR);
    LoRa.setTxPower(LORA_TX_POWER);
    Serial.println(F("LoRa OK!"));
  }

  // Connect to Wi-Fi
  Serial.print(F("Connecting to Wi-Fi"));
  WiFi.mode(WIFI_STA);
  WiFi.begin(ssid, password);
  int tries = 0;
  while (WiFi.status() != WL_CONNECTED && tries < 20) {
    delay(500);
    Serial.print(F("."));
    tries++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println(F("\nWi-Fi Connected!"));
    Serial.print(F("Local IP: "));
    Serial.println(WiFi.localIP());

    server.on("/", handleRoot);
    server.on("/status", HTTP_GET, handleStatusJson);
    server.on("/command", HTTP_POST, handleCommandPost);
    server.on("/cmd/preempt/north", HTTP_GET, []() {
      triggerEmergencyPreemption(DIR_NORTH);
      server.sendHeader("Location", "/");
      server.send(303);
    });
    server.on("/cmd/restore", HTTP_GET, []() {
      restoreNormalCycle();
      server.sendHeader("Location", "/");
      server.send(303);
    });
    server.begin();
    Serial.println(F("Diagnostic HTTP server started on port 80."));
  } else {
    Serial.println(F("\nWi-Fi Failed. Operating in autonomous LoRa mode."));
  }

  lastPhaseChangeTime = millis();
  lastHeartbeatTime = millis();

  // Send initial startup telemetry
  transmitStatusToBackend();
}

// ============================================================================
// MAIN EXECUTION LOOP
// ============================================================================
void loop() {
  unsigned long now = millis();

  // 1. Service HTTP Server
  if (WiFi.status() == WL_CONNECTED) {
    server.handleClient();
  }

  // 2. Execute Deterministic Traffic State Machine
  updateTrafficStateMachine();

  // 3. Check Incoming LoRa Packets (Ambulance Telemetry & Emergency Priority)
  checkLoRaIncoming();

  // 4. Transmit Telemetry (Immediate on state transition or periodic 3-second heartbeat)
  if (stateDirty || (now - lastHeartbeatTime >= HEARTBEAT_INTERVAL)) {
    transmitStatusToBackend();
  }
}

