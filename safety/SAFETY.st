(* GENERATED from matrix.js by build.js. IEC 61131-3 structured text.
   Study code. Not compiled on a PLC, not assessed, not certified. The tested version is matrix.js.
   xxx_VALID is FALSE on a broken wire, a value outside 4-20 mA, or a lost message.
   SPEED_KMH comes from the safety encoders, not from the driving computer. *)
FUNCTION_BLOCK FB_TRUCK_SAFETY
VAR_INPUT
  ESD01_OK : BOOL; (* Emergency stop buttons, 4 around the truck, in series *)
  RMT01_OK : BOOL; (* Remote emergency stop radio, healthy and not pressed *)
  HB_DRIVE_MS : REAL; HB_DRIVE_MS_VALID : BOOL; (* Age of the driving computer heartbeat *)
  HB_ROOM_MS : REAL; HB_ROOM_MS_VALID : BOOL; (* Age of the control room heartbeat *)
  BRK01_BAR : REAL; BRK01_BAR_VALID : BOOL; (* Brake accumulator pressure A *)
  BRK02_BAR : REAL; BRK02_BAR_VALID : BOOL; (* Brake accumulator pressure B *)
  STR01_DEV : REAL; STR01_DEV_VALID : BOOL; (* Steering angle against command *)
  LID00_OK : BOOL; (* LiDAR self-test: window, channels, packets *)
  SON01_M : REAL; SON01_M_VALID : BOOL; (* Front sonar distance, while moving over 1 km/h *)
  FIR01_OK : BOOL; (* Fire detection loop, engine bay *)
  LAD01_OK : BOOL; (* Access ladder up and gate closed *)
  KEY01_RUN : BOOL; (* Lockout key in RUN, removable only in LOCKED *)
  FIR01_WIRE_OK : BOOL; (* fire loop intact: tells a real fire from a broken wire *)
  SPEED_KMH : REAL; AREA_CLEAR : BOOL; RESTART_PB : BOOL;
END_VAR
VAR_OUTPUT
  PRP01_EN : BOOL; (* Allow drive power *)
  SVB01_REL : BOOL; (* Release service brake *)
  SPB01_REL : BOOL; (* Release spring parking brake *)
  ENG01_RUN : BOOL; (* Allow engine to run *)
  SUP01_FIRE : BOOL; (* Release fire suppression *)
  HRN01 : BOOL; (* Horn *)
  LMP01_BLUE : BOOL; (* Blue lamp: locked out *)
END_VAR
VAR
  TRIP_ESD01_OK : BOOL; T_ESD01_OK : TON;
  TRIP_RMT01_OK : BOOL; T_RMT01_OK : TON;
  TRIP_HB_DRIVE_MS : BOOL; T_HB_DRIVE_MS : TON;
  TRIP_HB_ROOM_MS : BOOL; T_HB_ROOM_MS : TON;
  TRIP_BRK01_BAR : BOOL; T_BRK01_BAR : TON;
  TRIP_BRK02_BAR : BOOL; T_BRK02_BAR : TON;
  TRIP_STR01_DEV : BOOL; T_STR01_DEV : TON;
  TRIP_LID00_OK : BOOL; T_LID00_OK : TON;
  TRIP_SON01_M : BOOL; T_SON01_M : TON;
  TRIP_FIR01_OK : BOOL; T_FIR01_OK : TON;
  TRIP_LAD01_OK : BOOL; T_LAD01_OK : TON;
  TRIP_KEY01_RUN : BOOL; T_KEY01_RUN : TON;
  STATE : INT := 0; (* 0 stopped, 1 warning, 2 run *)
  ARMED, FIRE, ALL_OK, ANY_TRIP, RUN, SLOW : BOOL; T_WARN : TON;
END_VAR

(* 1. Each input must stay bad for its filter time before it trips. A trip is latched. *)
T_ESD01_OK(IN := NOT (ESD01_OK), PT := T#0ms); IF T_ESD01_OK.Q THEN TRIP_ESD01_OK := TRUE; END_IF;
T_RMT01_OK(IN := NOT (RMT01_OK), PT := T#0ms); IF T_RMT01_OK.Q THEN TRIP_RMT01_OK := TRUE; END_IF;
T_HB_DRIVE_MS(IN := NOT (HB_DRIVE_MS_VALID AND HB_DRIVE_MS <= 300.0), PT := T#0ms); IF T_HB_DRIVE_MS.Q THEN TRIP_HB_DRIVE_MS := TRUE; END_IF;
T_HB_ROOM_MS(IN := NOT (HB_ROOM_MS_VALID AND HB_ROOM_MS <= 5000.0), PT := T#0ms); IF T_HB_ROOM_MS.Q THEN TRIP_HB_ROOM_MS := TRUE; END_IF;
T_BRK01_BAR(IN := NOT (BRK01_BAR_VALID AND BRK01_BAR >= 130.0), PT := T#200ms); IF T_BRK01_BAR.Q THEN TRIP_BRK01_BAR := TRUE; END_IF;
T_BRK02_BAR(IN := NOT (BRK02_BAR_VALID AND BRK02_BAR >= 130.0), PT := T#200ms); IF T_BRK02_BAR.Q THEN TRIP_BRK02_BAR := TRUE; END_IF;
T_STR01_DEV(IN := NOT (STR01_DEV_VALID AND STR01_DEV <= 5.0), PT := T#300ms); IF T_STR01_DEV.Q THEN TRIP_STR01_DEV := TRUE; END_IF;
T_LID00_OK(IN := NOT (LID00_OK), PT := T#300ms); IF T_LID00_OK.Q THEN TRIP_LID00_OK := TRUE; END_IF;
T_SON01_M(IN := NOT ((SPEED_KMH < 1.0) OR (SON01_M_VALID AND SON01_M >= 2.0)), PT := T#100ms); IF T_SON01_M.Q THEN TRIP_SON01_M := TRUE; END_IF;
T_FIR01_OK(IN := NOT (FIR01_OK), PT := T#0ms); IF T_FIR01_OK.Q THEN TRIP_FIR01_OK := TRUE; END_IF;
T_LAD01_OK(IN := NOT (LAD01_OK), PT := T#0ms); IF T_LAD01_OK.Q THEN TRIP_LAD01_OK := TRUE; END_IF;
T_KEY01_RUN(IN := NOT (KEY01_RUN), PT := T#0ms); IF T_KEY01_RUN.Q THEN TRIP_KEY01_RUN := TRUE; END_IF;
IF NOT FIR01_OK AND FIR01_WIRE_OK THEN FIRE := TRUE; END_IF;
ALL_OK := (ESD01_OK)
  AND (RMT01_OK)
  AND (HB_DRIVE_MS_VALID AND HB_DRIVE_MS <= 300.0)
  AND (HB_ROOM_MS_VALID AND HB_ROOM_MS <= 5000.0)
  AND (BRK01_BAR_VALID AND BRK01_BAR >= 130.0)
  AND (BRK02_BAR_VALID AND BRK02_BAR >= 130.0)
  AND (STR01_DEV_VALID AND STR01_DEV <= 5.0)
  AND (LID00_OK)
  AND ((SPEED_KMH < 1.0) OR (SON01_M_VALID AND SON01_M >= 2.0))
  AND (FIR01_OK)
  AND (LAD01_OK)
  AND (KEY01_RUN);
ANY_TRIP := TRIP_ESD01_OK OR TRIP_RMT01_OK OR TRIP_HB_DRIVE_MS OR TRIP_HB_ROOM_MS OR TRIP_BRK01_BAR OR TRIP_BRK02_BAR OR TRIP_STR01_DEV OR TRIP_LID00_OK OR TRIP_SON01_M OR TRIP_FIR01_OK OR TRIP_LAD01_OK OR TRIP_KEY01_RUN;
SLOW := SPEED_KMH < 0.5;

(* 2. Restart: standing still, area clear, all inputs healthy, and a fresh press of the button. *)
IF ANY_TRIP THEN STATE := 0; END_IF;
IF NOT RESTART_PB THEN ARMED := TRUE; END_IF;
CASE STATE OF
  0: IF RESTART_PB AND ARMED AND AREA_CLEAR AND ALL_OK AND SPEED_KMH < 0.1 THEN
       TRIP_ESD01_OK := FALSE;
       TRIP_RMT01_OK := FALSE;
       TRIP_HB_DRIVE_MS := FALSE;
       TRIP_HB_ROOM_MS := FALSE;
       TRIP_BRK01_BAR := FALSE;
       TRIP_BRK02_BAR := FALSE;
       TRIP_STR01_DEV := FALSE;
       TRIP_LID00_OK := FALSE;
       TRIP_SON01_M := FALSE;
       TRIP_FIR01_OK := FALSE;
       TRIP_LAD01_OK := FALSE;
       TRIP_KEY01_RUN := FALSE;
       FIRE := FALSE; ARMED := FALSE; STATE := 1;
     END_IF;
  1: IF NOT AREA_CLEAR THEN STATE := 0; ELSIF T_WARN.Q THEN STATE := 2; END_IF;
END_CASE;
T_WARN(IN := STATE = 1, PT := T#4000ms);

(* 3. Outputs. Everything is off without power, which means brakes on. *)
RUN := STATE = 2;
PRP01_EN := RUN;
SVB01_REL := RUN;
SPB01_REL := RUN OR (NOT SLOW AND NOT (TRIP_ESD01_OK OR TRIP_BRK01_BAR OR TRIP_BRK02_BAR OR TRIP_KEY01_RUN));
ENG01_RUN := NOT (TRIP_ESD01_OK OR TRIP_FIR01_OK OR TRIP_KEY01_RUN);
SUP01_FIRE := FIRE AND SLOW;
HRN01 := STATE = 1 AND (T_WARN.ET < T#500ms OR (T_WARN.ET >= T#1000ms AND T_WARN.ET < T#1500ms));
LMP01_BLUE := NOT KEY01_RUN AND NOT RUN AND SLOW;
END_FUNCTION_BLOCK
