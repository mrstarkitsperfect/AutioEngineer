# name=AutioEngineer
# url=https://github.com/mrstarkitsperfect/autioengineer
"""
AutioEngineer bridge for FL Studio.

This is an FL Studio MIDI controller script. It lets the AutioEngineer overlay
app steer FL Studio over a pair of virtual MIDI ports using SysEx messages.

Rule: FL Studio always records the audio. This script only presses FL's own
buttons (play, stop, record, song position, markers) and reports back what FL
is doing (armed mixer tracks, playing, recording, position, tempo).

Install: copy this whole "AutioEngineer" folder into
  Documents/Image-Line/FL Studio/Settings/Hardware/
See docs/TESTING.md in the repository for the full setup.

Message format (both directions), inside F0 7D 41 45 ... F7:
  type|key=value|key=value      (printable ASCII only)
"""

import device
import transport
import mixer
import general
import ui
import arrangement

SCRIPT_VERSION = "0.1.2"
HEADER = bytes([0xF0, 0x7D, 0x41, 0x45])  # 7D = non-commercial ID, "AE"
FOOTER = bytes([0xF7])

ABSTICKS = 2  # midi.SONGLENGTH_ABSTICKS
BARS = 3      # midi.SONGLENGTH_BARS

POS_EVERY_IDLES = 5        # send position about every 100 ms while playing
HEARTBEAT_EVERY_IDLES = 50  # send full state about once a second anyway

# Messages this script sends. FL often puts the "AutioEngineer to FL" output on the
# same port as the input, so our own messages can come straight back to us. Answering
# them would loop forever and freeze FL, so they are ignored.
OWN_TYPES = ("state", "done", "bye", "error")


# ---------------------------------------------------------------------------
# Small helpers (kept free of FL calls so they can be unit tested)
# ---------------------------------------------------------------------------

def clean(value):
    """Make a value safe to put in a message: printable ASCII, no separators."""
    text = str(value)
    out = []
    for ch in text:
        code = ord(ch)
        if ch in "|=;,":
            out.append(" ")
        elif 32 <= code < 127:
            out.append(ch)
        else:
            out.append("?")
    return "".join(out)


def encode(msg_type, fields):
    parts = [clean(msg_type)]
    for key in sorted(fields):
        parts.append(clean(key) + "=" + clean(fields[key]))
    return "|".join(parts)


def decode(text):
    parts = text.split("|")
    fields = {}
    for part in parts[1:]:
        if "=" in part:
            key, value = part.split("=", 1)
            fields[key] = value
    return parts[0], fields


def to_int(value, default=0):
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return default


def safe(fn, default=None):
    """Call an FL API function; older FL versions may not have it."""
    try:
        return fn()
    except Exception:  # noqa: BLE001 - FL raises different errors per version
        return default


# ---------------------------------------------------------------------------
# Bridge
# ---------------------------------------------------------------------------

class Bridge:
    def __init__(self):
        self.heard = 0  # messages received from the app (shown in its diagnostics)
        self.echoes = 0  # our own messages that looped back
        self.idles = 0
        self.last_state = ""
        self.last_pos = None
        self.job = None  # current take or punch the app asked for

    # -- sending -----------------------------------------------------------

    def send(self, msg_type, fields):
        payload = encode(msg_type, fields).encode("ascii", "replace")
        safe(lambda: device.midiOutSysex(HEADER + payload + FOOTER))

    def fl_info(self):
        major = safe(lambda: ui.getVersion(0), 0)
        minor = safe(lambda: ui.getVersion(1), 0)
        return {
            "script": SCRIPT_VERSION,
            "api": safe(general.getVersion, 0),
            "major": major,
            "minor": minor,
            "version": safe(lambda: ui.getVersion(4), ""),
            "ppq": safe(general.getRecPPQ, 96),
        }

    def armed_tracks(self):
        armed = []
        count = safe(mixer.trackCount, 0) or 0
        for index in range(count):
            if safe(lambda: mixer.isTrackArmed(index), False):
                name = safe(lambda: mixer.getTrackName(index), "") or ("Insert %d" % index)
                armed.append("%d:%s" % (index, clean(name).replace(":", " ")))
        return ";".join(armed)

    def tempo(self):
        value = safe(mixer.getCurrentTempo, 0) or 0
        if value > 1000:  # some versions report BPM * 1000
            value = value / 1000.0
        return round(value, 2)

    def state_fields(self):
        return {
            "playing": 1 if safe(transport.isPlaying, False) else 0,
            "recording": 1 if safe(transport.isRecording, False) else 0,
            "songmode": safe(transport.getLoopMode, 0),
            "armed": self.armed_tracks(),
            "tempo": self.tempo(),
            "job": self.job["kind"] + ":" + self.job["phase"] if self.job else "",
            "heard": self.heard,
        }

    def send_state(self, force=False):
        fields = self.state_fields()
        text = encode("state", fields)
        if force or text != self.last_state:
            self.last_state = text
            fields["pos"] = safe(lambda: transport.getSongPos(ABSTICKS), 0)
            fields["bar"] = safe(lambda: transport.getSongPos(BARS), 1)
            self.send("state", fields)

    def send_pos(self):
        pos = safe(lambda: transport.getSongPos(ABSTICKS), 0)
        if pos != self.last_pos:
            self.last_pos = pos
            self.send("pos", {"pos": pos, "bar": safe(lambda: transport.getSongPos(BARS), 1)})

    # -- commands from the app ---------------------------------------------

    def is_echo(self, msg_type, f):
        if msg_type in OWN_TYPES:
            return True
        if msg_type == "hello":
            return "script" in f  # our hello carries the script version; the app's is empty
        if msg_type == "pos":
            return "ticks" not in f  # the app's pos is an order with ticks; ours reports pos/bar
        return False

    def handle(self, text):
        msg_type, f = decode(text)
        if self.is_echo(msg_type, f):
            self.echoes += 1
            if self.echoes == 1:
                log("Our own messages are coming back (the Output 'AutioEngineer to FL' shares our port). Ignoring them.")
            return
        self.heard += 1
        if msg_type == "hello":
            if self.heard == 1:
                log("Heard the AutioEngineer app.")
                safe(lambda: ui.setHintMsg("AutioEngineer connected"))
            if not safe(device.isAssigned, True):
                log("Can't answer the app: no MIDI output port is assigned. In Options > MIDI settings, "
                    "set the Output 'AutioEngineer from FL' to the same Port number as the Input.")
            info = self.fl_info()
            self.send("hello", info)
            self.send_state(force=True)
        elif msg_type == "play":
            if not safe(transport.isPlaying, False):
                transport.start()
        elif msg_type == "stop":
            self.job = None
            if safe(transport.isPlaying, False):
                transport.stop()
            self.record_off()
        elif msg_type == "pos":
            self.song_mode()
            transport.setSongPos(max(0, to_int(f.get("ticks"))), ABSTICKS)
        elif msg_type == "marker":
            arrangement.addAutoTimeMarker(max(0, to_int(f.get("ticks"))), f.get("name", "AE"))
        elif msg_type == "take":
            self.start_take(f)
        elif msg_type == "punch":
            self.start_punch(f)
        elif msg_type == "abort":
            self.finish("aborted")
        self.send_state()

    def song_mode(self):
        if safe(transport.getLoopMode, 1) == 0:
            transport.setLoopMode()

    def record_on(self):
        if not safe(transport.isRecording, False):
            transport.record()

    def record_off(self):
        if safe(transport.isRecording, False):
            transport.record()

    def start_take(self, f):
        """One Take It: record from `start` until the artist stops (or `end`)."""
        if safe(transport.isPlaying, False):
            transport.stop()
        self.song_mode()
        start = max(0, to_int(f.get("start")))
        self.job = {
            "kind": "take",
            "phase": "rec",
            "id": f.get("id", ""),
            "start": start,
            "end": to_int(f.get("end")),
            "rec_from": start,
        }
        if f.get("marker"):
            arrangement.addAutoTimeMarker(start, f.get("marker"))
        transport.setSongPos(start, ABSTICKS)
        self.record_on()
        transport.start()

    def start_punch(self, f):
        """Punch-In: roll back `preroll` ticks, drop in at `start`, out at `end`.

        method=dropin  : play the pre-roll without recording, switch record on
                         exactly at the punch-in point.
        method=preroll : record the pre-roll too (safer on FL versions where
                         switching record on mid-playback does not capture).
        """
        if safe(transport.isPlaying, False):
            transport.stop()
        self.record_off()
        self.song_mode()
        start = max(0, to_int(f.get("start")))
        end = to_int(f.get("end"))
        preroll = max(0, to_int(f.get("preroll")))
        method = f.get("method", "dropin")
        roll_from = max(0, start - preroll)
        self.job = {
            "kind": "punch",
            "phase": "preroll",
            "id": f.get("id", ""),
            "start": start,
            "end": end,
            "method": method,
            "rec_from": roll_from,
        }
        if f.get("marker"):
            arrangement.addAutoTimeMarker(start, f.get("marker"))
        transport.setSongPos(roll_from, ABSTICKS)
        if method == "preroll" or roll_from >= start:
            self.record_on()
            self.job["phase"] = "rec"
        transport.start()

    def finish(self, reason):
        job = self.job
        self.job = None
        if safe(transport.isPlaying, False):
            transport.stop()
        self.record_off()
        if job:
            self.send("done", {
                "id": job["id"],
                "kind": job["kind"],
                "reason": reason,
                "start": job["start"],
                "from": job["rec_from"],
                "end": self.last_pos if self.last_pos is not None else 0,
            })

    def tick_job(self):
        job = self.job
        if not job:
            return
        playing = safe(transport.isPlaying, False)
        pos = safe(lambda: transport.getSongPos(ABSTICKS), 0)
        self.last_pos = pos
        if not playing:
            # The artist (or FL) stopped playback.
            self.finish("stopped")
            return
        if job["phase"] == "preroll" and pos >= job["start"]:
            self.record_on()
            job["phase"] = "rec"
        if job["phase"] == "rec" and job["end"] > 0 and pos >= job["end"]:
            self.finish("end")

    # -- FL callbacks --------------------------------------------------------

    def on_idle(self):
        self.idles += 1
        self.tick_job()
        if self.idles % HEARTBEAT_EVERY_IDLES == 0:
            self.send_state(force=True)
        else:
            self.send_state()
            if self.idles % POS_EVERY_IDLES == 0 and safe(transport.isPlaying, False):
                self.send_pos()


def log(text):
    print("[AutioEngineer] " + text)


def matches(event):
    """Our SysEx message? (other devices on the same port are left alone)"""
    try:
        data = event.sysex
        return bool(data) and bytes(data[:4]) == HEADER
    except Exception:  # noqa: BLE001 - non-SysEx events may not carry .sysex
        return False


def take_sysex(event):
    event.handled = True
    data = bytes(event.sysex)
    payload = data[4:-1] if data[-1:] == FOOTER else data[4:]
    try:
        bridge.handle(payload.decode("ascii", "replace"))
    except Exception as err:  # noqa: BLE001 - never crash FL's script host
        log("Error: %s" % err)
        bridge.send("error", {"message": err})


bridge = Bridge()


def OnInit():
    port = safe(device.getPortNumber, -1)
    assigned = safe(device.isAssigned, False)
    log("Script %s loaded (MIDI port %s). Output port %s." % (
        SCRIPT_VERSION, port, "assigned" if assigned else "NOT assigned: set the Output 'AutioEngineer from FL' to the same port number"))
    safe(lambda: ui.setHintMsg("AutioEngineer script loaded"))
    bridge.send("hello", bridge.fl_info())
    bridge.send_state(force=True)


def OnDeInit():
    bridge.send("bye", {})


def OnIdle():
    bridge.on_idle()


def OnRefresh(flags):
    bridge.send_state()


def OnMidiIn(event):
    # Take our messages at the first chance, before FL processes them.
    if matches(event):
        take_sysex(event)


def OnSysEx(event):
    if matches(event):
        take_sysex(event)
