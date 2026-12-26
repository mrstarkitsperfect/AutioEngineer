# name=AutioEngineer
# url=https://github.com/mrstarkitsperfect/autioengineer
"""
AutioEngineer bridge for FL Studio.

This is an FL Studio MIDI controller script. It lets the AutioEngineer overlay
app steer FL Studio over a pair of virtual MIDI ports using SysEx messages.

Rule: FL Studio always records the audio. This script only presses FL's own
buttons (play, stop, record, song position, markers), moves mixer faders, pans,
mutes and solos, writes step patterns for channels that are already in the
Channel Rack, and reports back what FL is doing (armed mixer tracks, playing,
recording, position, tempo).

Install: copy this whole "AutioEngineer" folder into
  Documents/Image-Line/FL Studio/Settings/Hardware/
See docs/TESTING.md in the repository for the full setup.

Message format (both directions), inside F0 7D 41 45 ... F7:
  type|key=value|key=value      (printable ASCII only)
"""

import math
import re
import types

import device
import transport
import midi
import mixer
import channels
import patterns
import general
import ui
import arrangement

try:
    import plugins
except ImportError:  # very old FL Studio
    plugins = None

SCRIPT_VERSION = "0.4.2"
EQ_API = 35  # first scripting version with the mixer EQ
HEADER = bytes([0xF0, 0x7D, 0x41, 0x45])  # 7D = non-commercial ID, "AE"
FOOTER = bytes([0xF7])

ABSTICKS = 2  # midi.SONGLENGTH_ABSTICKS
BARS = 3      # midi.SONGLENGTH_BARS

POS_EVERY_IDLES = 5        # send position about every 100 ms while playing
HEARTBEAT_EVERY_IDLES = 50  # send full state about once a second anyway

# Messages this script sends. FL often puts the "AutioEngineer to FL" output on the
# same port as the input, so our own messages can come straight back to us. Answering
# them would loop forever and freeze FL, so they are ignored.
OWN_TYPES = ("state", "done", "bye", "error", "tracks", "channels", "plugins", "did")

STEPS_PER_PATTERN = 16  # one bar in the step sequencer
STEP_PITCH = 0          # midi.pPitch
STEP_VELOCITY = 1       # midi.pVelocity
DONT_PROMPT_NAME = 2    # midi.FFNEP_DontPromptName
KNOB_CHUNK = 16         # plugin controls per message
MIX_FULL = 12800        # a slot's mix knob all the way up
KNOB_LAST = 4096        # past this, FL lists MIDI messages instead of a VST's controls
SETTLE_IDLES = 10       # how long to wait for FL to follow a move (about 0.2 s)
LIST_CHUNK = 12         # names per message, so one SysEx never gets huge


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


def to_float(value, default=0.0):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    return number if math.isfinite(number) else default


def fader_guess(value, delta_db):
    """Fader position that is `delta_db` away from `value`, on FL's fader curve."""
    gain = (math.exp(value * math.log(11)) - 1) * 10 ** (delta_db / 20.0)
    return min(1.0, max(0.0, math.log(1 + gain) / math.log(11)))


def settle(read, old):
    """After a move: wait until FL's reading leaves `old` and holds still, then return it.

    FL 2026 carries out a move a moment later, so reading straight back shows the old value.
    Older versions follow at once and never wait here. FL can only get on with it while the
    script isn't running, so this is a generator: each `yield` is one OnIdle.
    """
    last = read()
    if last != old:
        return last
    for _ in range(SETTLE_IDLES):
        yield
        now = read()
        if now != old and now == last:
            break
        last = now
    return last


def land(put, read, want, low, high, close=0.0, steps=20):
    """Turn a 0-1 control until it reads `want`. low and high are its readings at 0 and 1.

    Returns (how far off, position, reading) of the best spot, and leaves the control there.
    """
    a, b = (0.0, low), (1.0, high)
    rising = high > low
    best, was, at, moved = None, read(), None, False
    for n in range(steps):
        share = (want - a[1]) / (b[1] - a[1]) if n % 2 == 0 and a[1] != b[1] else 0.5
        share = min(1.0, max(0.0, share)) if n == 0 else min(0.98, max(0.02, share))
        at = a[0] + (b[0] - a[0]) * share
        put(at)
        now = yield from settle(read, was)
        if now is None:
            break
        moved = moved or now != was
        was = now
        if best is None or abs(now - want) < best[0]:
            best = (abs(now - want), at, now)
        if best[0] <= close or (n == 2 and not moved):  # there, or it isn't listening
            break
        if (now < want) == rising:
            a = (at, now)
        else:
            b = (at, now)
    if best and best[1] != at:
        put(best[1])
        yield from settle(read, was)
    return best


READING = re.compile(r"([-+]?\d+(?:[.,]\d+)?)\s*(khz|hz|k|ms|sec|s|db|%)?(?![a-z])", re.I)


def reading(text):
    """The number a plugin shows: "1.2 kHz" -> 1200, "0.5 s" -> 500, "4.0:1" -> 4; or None."""
    text = str(text)
    if re.search(r"-\s*(inf|oo)", text, re.I):
        return -200.0
    m = READING.search(text)
    if not m:
        return None
    number = float(m.group(1).replace(",", "."))
    unit = (m.group(2) or "").lower()
    return number * 1000 if unit in ("khz", "k", "s", "sec") else number


def parse_hits(text):
    """"0:100 4:90:36" -> [(step, velocity, pitch or None), ...]; bad entries are dropped."""
    hits = []
    for item in text.split():
        parts = item.split(":")
        step = to_int(parts[0], -1)
        if not 0 <= step < STEPS_PER_PATTERN:
            continue
        velocity = min(127, max(1, to_int(parts[1], 100))) if len(parts) > 1 else 100
        pitch = min(127, max(0, to_int(parts[2], 60))) if len(parts) > 2 else None
        hits.append((step, velocity, pitch))
    return hits


class Refused(Exception):
    """The order can't be done safely; the text is shown to the artist."""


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
        self.work = []  # orders under way: [generator, order id], one at a time
        self.working = False
        self.quiet = False  # the app said it is closing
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
        # Closing a MIDI input while messages pour in can hang Windows, so the app says goodbye first.
        self.quiet = msg_type == "leave"
        if self.quiet:
            return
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
        elif msg_type == "gettracks":
            self.send_tracks()
        elif msg_type == "getchannels":
            self.send_channels()
        elif msg_type == "getplugins":
            self.send_plugins()
        elif msg_type in ORDERS:
            self.run_order(msg_type, f)
        self.send_state()

    # -- mixer and patterns (each order answers with one "did") -------------

    def run_order(self, msg_type, f):
        self.work.append([self.carry_out(msg_type, f), f.get("id", "")])
        if len(self.work) == 1:
            self.go_on()

    def carry_out(self, msg_type, f):
        fields = ORDERS[msg_type](self, f)
        if isinstance(fields, types.GeneratorType):
            fields = yield from fields
        return fields

    def go_on(self):
        """Carry on with the order under way until it has to wait for FL, then with the next."""
        while self.work and not self.working:  # FL may call us again in the middle of a move
            steps, order_id = self.work[0]
            self.working = True
            try:
                next(steps)
                return
            except StopIteration as end:
                fields = dict(end.value, ok=1)
            except Refused as err:
                fields = {"ok": 0, "message": err}
            except Exception as err:  # noqa: BLE001 - always answer, so the app never waits
                log("Error in an order: %s" % err)
                fields = {"ok": 0, "message": "FL Studio said: %s" % err}
            finally:
                self.working = False
            self.work.pop(0)
            fields["id"] = order_id
            self.send("did", fields)

    def send_list(self, msg_type, items):
        chunks = [items[i:i + LIST_CHUNK] for i in range(0, len(items), LIST_CHUNK)] or [[]]
        for n, chunk in enumerate(chunks):
            self.send_items(msg_type, chunk, n, len(chunks))

    def send_items(self, msg_type, chunk, part, parts):
        fields = {"part": part, "parts": parts}
        for n, item in enumerate(chunk):
            fields["i%02d" % n] = item
        self.send(msg_type, fields)

    def send_tracks(self):
        """Mixer tracks worth talking about: the master, renamed inserts and armed ones."""
        items = []
        for index in range(safe(mixer.trackCount, 0) or 0):
            name = safe(lambda: mixer.getTrackName(index), "") or ""
            renamed = name and name != "Insert %d" % index and name != "Current"
            if index and not renamed and not safe(lambda: mixer.isTrackArmed(index), False):
                continue
            db = safe(lambda: mixer.getTrackVolume(index, 1), 0.0)
            pan = safe(lambda: mixer.getTrackPan(index), 0.0)
            muted = 1 if safe(lambda: mixer.isTrackMuted(index), False) else 0
            items.append("%d:%.1f:%.2f:%d:%s" % (index, db, pan, muted, name or "Insert %d" % index))
        self.send_list("tracks", items)

    def send_channels(self):
        items = []
        for index in range(safe(channels.channelCount, 0) or 0):
            kind = safe(lambda: channels.getChannelType(index), 0)
            items.append("%d:%d:%s" % (index, kind, safe(lambda: channels.getChannelName(index), "") or ""))
        self.send_list("channels", items)

    def send_plugins(self):
        """Every plugin that is loaded: on the mixer (slot 0-9) and in the Channel Rack (slot -1)."""
        items = []
        if plugins:
            for index in range(safe(mixer.trackCount, 0) or 0):
                for slot in range(10):
                    if safe(lambda: plugins.isValid(index, slot), False):
                        items.append("%d:%d:%s" % (index, slot, safe(lambda: plugins.getPluginName(index, slot), "") or ""))
            for index in range(safe(channels.channelCount, 0) or 0):
                if safe(lambda: plugins.isValid(index, -1), False):
                    items.append("%d:-1:%s" % (index, safe(lambda: plugins.getPluginName(index, -1), "") or ""))
        self.send_list("plugins", items)

    def plugin_arg(self, f):
        if not plugins:
            raise Refused("This FL Studio version doesn't let me reach plugins.")
        index, slot = to_int(f.get("index"), -1), to_int(f.get("slot"), -1)
        if index < 0 or not plugins.isValid(index, slot) or clean(plugins.getPluginName(index, slot)) != f.get("plugin"):
            raise Refused("That plugin isn't where it was. Try again.")
        return index, slot

    def order_knobs(self, f):
        """Names, positions and readings of a plugin's controls, a few at a time."""
        index, slot = self.plugin_arg(f)
        count = min(KNOB_LAST, plugins.getParamCount(index, slot))
        at, blanks, out = max(0, to_int(f.get("from"))), 0, {}
        while at < count and len(out) < KNOB_CHUNK and blanks < 100:
            name = safe(lambda: plugins.getParamName(at, index, slot), "") or ""
            if name.strip():
                blanks = 0
                shown = str(self.shown(at, index, slot)).replace(":", " ")
                out["k%02d" % len(out)] = "%d:%.5f:%s:%s" % (at, plugins.getParamValue(at, index, slot), shown, name)
            else:
                blanks += 1
            at += 1
        out["next"] = at if at < count and blanks < 100 else -1
        return out

    def shown(self, param, index, slot):
        return safe(lambda: plugins.getParamValueString(param, index, slot), "") or ""

    def order_turnknob(self, f):
        """Turn one plugin control: to a position (value), by an amount (by), or to a reading (goal)."""
        index, slot = self.plugin_arg(f)
        param = to_int(f.get("param"), -1)
        if not 0 <= param < plugins.getParamCount(index, slot) or clean(plugins.getParamName(param, index, slot)) != f.get("name"):
            raise Refused("That plugin's controls changed. Try again.")
        before, was = plugins.getParamValue(param, index, slot), self.shown(param, index, slot)

        def put(v):
            plugins.setParamValue(min(1.0, max(0.0, v)), param, index, slot)

        def read():
            return reading(self.shown(param, index, slot))

        def position():
            return plugins.getParamValue(param, index, slot)

        if "goal" in f:
            goal, first = to_float(f.get("goal")), read()
            put(0.0)
            low = yield from settle(read, first)
            put(1.0)
            high = yield from settle(read, low)
            if low is None or high is None or low == high:
                put(before)
                raise Refused("That plugin doesn't show me its numbers, so I can only turn it up or down.")
            best = yield from land(put, read, goal, low, high)
            if best is None or best[0] > max(1.0, abs(goal) * 0.15):
                put(before)
                raise Refused("It only goes from %g to %g." % (min(low, high), max(low, high)))
        else:
            want = before + to_float(f.get("by")) if "by" in f else to_float(f.get("value"), before)
            put(want)
            yield from settle(position, before)
        return {"prev": "%.6f" % before, "was": was, "value": "%.6f" % position(), "now": self.shown(param, index, slot)}

    def order_look(self, f):
        """What is in front in FL, and what the mouse is on (FL's own hint)."""
        out = {
            "window": safe(ui.getFocusedFormCaption, "") or "",
            "plugin": safe(ui.getFocusedPluginName, "") or "",
            "hint": safe(ui.getHintMsg, "") or "",
        }
        form = safe(ui.getFocusedFormID, -1)
        if out["plugin"] and isinstance(form, int) and form >= 0:
            if form >= 65536 or (form == 0 and safe(lambda: plugins.isValid(0, 0), False)):  # on the mixer
                out["index"], out["slot"] = form // 4194304, (form // 65536) % 64
            else:
                out["index"], out["slot"] = form, -1
        return out

    def order_plugmix(self, f):
        """How much of a mixer effect you hear: 0 is off (dry), 1 is all of it. FL keeps this per slot."""
        index, slot = self.plugin_arg(f)
        if slot < 0:
            raise Refused("That one makes the sound itself, so mute its channel instead.")
        event = mixer.getTrackPluginId(index, slot) + midi.REC_Plug_MixLevel

        def read():
            return general.processRECEvent(event, 0, midi.REC_GetValue)

        before = read()
        want = int(round(MIX_FULL * min(1.0, max(0.0, to_float(f.get("level"), 1.0)))))
        general.processRECEvent(event, want, midi.REC_Control | midi.REC_UpdateControl)
        if want != before and (yield from settle(read, before)) != want:
            raise Refused("FL didn't let me turn that slot.")
        return {"prev": "%.5f" % (before / float(MIX_FULL)), "level": "%.5f" % (want / float(MIX_FULL))}

    def track_arg(self, f):
        index = to_int(f.get("track"), -1)
        if not 0 <= index < (safe(mixer.trackCount, 0) or 0):
            raise Refused("That mixer track does not exist.")
        # Inserts can be moved or renamed after the app read the list.
        name = f.get("name")
        if name is not None and clean(mixer.getTrackName(index)) != name:
            raise Refused("The mixer changed since I last looked. Try again.")
        return index

    def order_nudge(self, f):
        """Move a fader by `db` decibels."""
        index = self.track_arg(f)
        delta = to_float(f.get("db"))
        before = mixer.getTrackVolume(index)
        before_db = mixer.getTrackVolume(index, 1)
        if before <= 0:
            raise Refused("That fader is all the way down. Raise it in FL first.")
        target = before_db + delta
        value = fader_guess(before, delta)

        def read():
            return mixer.getTrackVolume(index, 1)

        mixer.setTrackVolume(index, value)
        now_db = yield from settle(read, before_db)
        # FL's fader curve differs a little between versions: read the dB back and correct.
        for _ in range(6):
            miss = target - now_db
            if now_db == before_db or abs(miss) < 0.05:
                break
            better = fader_guess(value, miss)
            if better == value:
                break
            value = better
            mixer.setTrackVolume(index, value)
            now_db = yield from settle(read, now_db)
        return {"prev": "%.6f" % before, "db": "%.1f" % now_db, "was": "%.1f" % before_db}

    def turn(self, read, put, want):
        """Set something to an exact value and wait for FL to follow. Returns what it was."""
        before = read()
        if want != before:
            put(want)
            yield from settle(read, before)
        return before

    def order_setvol(self, f):
        """Put a fader back to an exact position (used by undo)."""
        index = self.track_arg(f)
        want = min(1.0, max(0.0, to_float(f.get("value"), mixer.getTrackVolume(index))))
        before = yield from self.turn(lambda: mixer.getTrackVolume(index), lambda v: mixer.setTrackVolume(index, v), want)
        return {"prev": "%.6f" % before, "db": "%.1f" % mixer.getTrackVolume(index, 1)}

    def order_setpan(self, f):
        index = self.track_arg(f)
        want = min(1.0, max(-1.0, to_float(f.get("value"))))
        before = yield from self.turn(lambda: mixer.getTrackPan(index), lambda v: mixer.setTrackPan(index, v), want)
        return {"prev": "%.4f" % before}

    def order_setmute(self, f):
        index, want = self.track_arg(f), 1 if to_int(f.get("on")) else 0
        before = yield from self.turn(lambda: 1 if mixer.isTrackMuted(index) else 0, lambda v: mixer.muteTrack(index, v), want)
        return {"prev": before}

    def order_setsolo(self, f):
        index, want = self.track_arg(f), 1 if to_int(f.get("on")) else 0
        before = yield from self.turn(lambda: 1 if mixer.isTrackSolo(index) else 0, lambda v: mixer.soloTrack(index, v), want)
        return {"prev": before}

    def order_settempo(self, f):
        self.not_while_recording()
        bpm = to_float(f.get("bpm"))
        if not 10 <= bpm <= 522:
            raise Refused("FL's tempo goes from 10 to 522 BPM.")

        def put(value):
            general.processRECEvent(midi.REC_Tempo, value, midi.REC_Control | midi.REC_UpdateControl)

        before = yield from self.turn(mixer.getCurrentTempo, put, int(round(bpm * 1000)))
        return {"prev": "%.3f" % (before / 1000.0), "bpm": "%.3f" % (mixer.getCurrentTempo() / 1000.0)}

    def order_setwidth(self, f):
        """Stereo separation knob: -1 is mono, 0 is untouched, 1 is widest."""
        index = self.track_arg(f)
        want = min(1.0, max(-1.0, to_float(f.get("value"))))
        before = yield from self.turn(lambda: mixer.getTrackStereoSep(index), lambda v: mixer.setTrackStereoSep(index, v), want)
        return {"prev": "%.4f" % before}

    def eq_arg(self, f):
        index = self.track_arg(f)
        if safe(general.getVersion, 0) < EQ_API or not hasattr(mixer, "setEqGain"):
            raise Refused("This FL Studio version doesn't let me turn the mixer EQ. Newer ones do.")
        band = to_int(f.get("band"), -1)
        if not 0 <= band < mixer.getEqBandCount():
            raise Refused("The mixer EQ has no such band.")
        return index, band

    def order_seteq(self, f):
        """Move one band of the insert's built-in EQ by `db`, around `hz`."""
        index, band = self.eq_arg(f)
        gain, freq = mixer.getEqGain(index, band), mixer.getEqFrequency(index, band)

        def db():
            return mixer.getEqGain(index, band, 1)

        was, hz = db(), to_float(f.get("hz"))
        want = min(18.0, max(-18.0, was + to_float(f.get("db"))))
        # FL takes knob positions, not dB or Hz, so home in on the reading we want.
        if hz > 0:
            yield from land(lambda v: mixer.setEqFrequency(index, band, v), lambda: math.log(max(1.0, mixer.getEqFrequency(index, band, 1))),
                            math.log(hz), math.log(20), math.log(20000), 0.01)
        best = yield from land(lambda v: mixer.setEqGain(index, band, v), db, want, -18.0, 18.0, 0.05)
        if best is None or best[0] > 1:
            mixer.setEqGain(index, band, gain)
            mixer.setEqFrequency(index, band, freq)
            raise Refused("The EQ didn't follow, so I put it back.")
        return {"prevgain": "%.6f" % gain, "prevfreq": "%.6f" % freq, "was": "%.1f" % was,
                "db": "%.1f" % db(), "hz": "%d" % mixer.getEqFrequency(index, band, 1)}

    def order_puteq(self, f):
        """Put one EQ band back to exact knob positions (used by undo)."""
        index, band = self.eq_arg(f)
        for key, read, put in (("gain", mixer.getEqGain, mixer.setEqGain), ("freq", mixer.getEqFrequency, mixer.setEqFrequency)):
            want = min(1.0, max(0.0, to_float(f.get(key), 0.5)))
            yield from self.turn(lambda: read(index, band), lambda v: put(index, band, v), want)  # noqa: B023 - used right here
        return {}

    def not_while_recording(self):
        if self.job or safe(transport.isRecording, False):
            raise Refused("Not while recording. Stop the take first.")

    def channel_arg(self, f):
        index = to_int(f.get("ch"), -1)
        if not 0 <= index < channels.channelCount():
            raise Refused("That channel is not in the Channel Rack.")
        if clean(channels.getChannelName(index)) != f.get("name", ""):
            raise Refused("The Channel Rack changed since I last looked. Try again.")
        return index

    def order_newpattern(self, f):
        """Pick an empty pattern and name it. Never writes over a pattern in use."""
        self.not_while_recording()
        back = patterns.patternNumber()
        patterns.findFirstNextEmptyPat(DONT_PROMPT_NAME)
        number = patterns.patternNumber()
        for index in range(channels.channelCount()):
            for step in range(STEPS_PER_PATTERN):
                if channels.getGridBit(index, step):
                    patterns.jumpToPattern(back)
                    raise Refused("FL didn't give me an empty pattern, so I left everything as it was.")
        old_name = patterns.getPatternName(number)
        patterns.setPatternName(number, f.get("name", "AE Beat"))
        return {"pat": number, "prevname": old_name}

    def order_steps(self, f):
        """Write one channel's hits into a pattern made by order_newpattern."""
        self.not_while_recording()
        index = self.channel_arg(f)
        number = to_int(f.get("pat"), 0)
        if number < 1:
            raise Refused("No pattern to write into.")
        patterns.jumpToPattern(number)
        hits = parse_hits(f.get("hits", ""))
        for step, velocity, pitch in hits:
            channels.setGridBit(index, step, 1)
            channels.setStepParameterByIndex(index, number, step, STEP_VELOCITY, velocity)
            if pitch is not None:
                channels.setStepParameterByIndex(index, number, step, STEP_PITCH, pitch)
        return {"count": len(hits)}

    def order_clearsteps(self, f):
        """Undo of order_steps: take out only the hits the app wrote."""
        self.not_while_recording()
        index = self.channel_arg(f)
        number = to_int(f.get("pat"), 0)
        if number < 1:
            raise Refused("No pattern to clear.")
        patterns.jumpToPattern(number)
        hits = parse_hits(f.get("hits", ""))
        for step, _velocity, _pitch in hits:
            channels.setGridBit(index, step, 0)
        return {"count": len(hits)}

    def order_namepattern(self, f):
        number = to_int(f.get("pat"), 0)
        if number < 1:
            raise Refused("No pattern to rename.")
        patterns.setPatternName(number, f.get("name", ""))
        return {}

    def order_playpattern(self, f):
        self.not_while_recording()
        number = to_int(f.get("pat"), 0)
        if number < 1:
            raise Refused("No pattern to play.")
        if safe(transport.isPlaying, False):
            transport.stop()
        patterns.jumpToPattern(number)
        if safe(transport.getLoopMode, 0) == 1:
            transport.setLoopMode()
        transport.start()
        return {}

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
        self.go_on()
        if self.quiet:
            return
        if self.idles % HEARTBEAT_EVERY_IDLES == 0:
            self.send_state(force=True)
        else:
            self.send_state()
            if self.idles % POS_EVERY_IDLES == 0 and safe(transport.isPlaying, False):
                self.send_pos()


ORDERS = {
    "nudge": Bridge.order_nudge,
    "setvol": Bridge.order_setvol,
    "setpan": Bridge.order_setpan,
    "setmute": Bridge.order_setmute,
    "setsolo": Bridge.order_setsolo,
    "settempo": Bridge.order_settempo,
    "setwidth": Bridge.order_setwidth,
    "knobs": Bridge.order_knobs,
    "turnknob": Bridge.order_turnknob,
    "plugmix": Bridge.order_plugmix,
    "look": Bridge.order_look,
    "seteq": Bridge.order_seteq,
    "puteq": Bridge.order_puteq,
    "newpattern": Bridge.order_newpattern,
    "steps": Bridge.order_steps,
    "clearsteps": Bridge.order_clearsteps,
    "namepattern": Bridge.order_namepattern,
    "playpattern": Bridge.order_playpattern,
}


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
