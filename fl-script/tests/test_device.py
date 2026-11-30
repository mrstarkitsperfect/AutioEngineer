"""Tests for the FL Studio bridge script, run against a fake FL Studio.

Run:  python -m unittest discover -s fl-script/tests
"""
import importlib
import os
import sys
import types
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT_DIR = os.path.join(HERE, "..", "AutioEngineer")


class FakeFL:
    """Just enough of FL Studio's scripting API for the bridge."""

    def __init__(self):
        self.playing = False
        self.recording = False
        self.loop_mode = 0  # pattern mode, like a fresh FL project
        self.pos = 0
        self.ppq = 96
        self.armed = {3}
        self.names = {0: "Master", 3: "Lead Vox"}
        self.markers = []
        self.sent = []
        self.assigned = True
        self.recorded_ranges = []  # (from, to) while record and play were on
        self._rec_from = None

    # transport
    def start(self):
        self.playing = True
        self._update_rec()

    def stop(self):
        self.playing = False
        self._update_rec()

    def record(self):
        self.recording = not self.recording
        self._update_rec()

    def _update_rec(self):
        capturing = self.playing and self.recording
        if capturing and self._rec_from is None:
            self._rec_from = self.pos
        elif not capturing and self._rec_from is not None:
            self.recorded_ranges.append((self._rec_from, self.pos))
            self._rec_from = None

    def advance(self, ticks):
        if self.playing:
            self.pos += ticks

    def install(self):
        fl = self
        modules = {
            "device": {
                "midiOutSysex": lambda data: fl.sent.append(bytes(data)),
                "isAssigned": lambda: fl.assigned,
                "getPortNumber": lambda: 200,
            },
            "transport": {
                "start": fl.start,
                "stop": fl.stop,
                "record": fl.record,
                "isPlaying": lambda: fl.playing,
                "isRecording": lambda: fl.recording,
                "getLoopMode": lambda: fl.loop_mode,
                "setLoopMode": lambda: setattr(fl, "loop_mode", 1 - fl.loop_mode),
                "getSongPos": lambda mode=-1: fl.pos if mode == 2 else fl.pos // (fl.ppq * 4) + 1,
                "setSongPos": lambda value, mode=-1: setattr(fl, "pos", int(value)),
            },
            "mixer": {
                "trackCount": lambda: 127,
                "isTrackArmed": lambda i: i in fl.armed,
                "getTrackName": lambda i: fl.names.get(i, "Insert %d" % i),
                "getCurrentTempo": lambda: 140000,
            },
            "general": {"getVersion": lambda: 36, "getRecPPQ": lambda: fl.ppq},
            "ui": {
                "getVersion": lambda mode=4: {0: 26, 1: 1, 4: "Producer Edition v26.1.6"}.get(mode, 0),
                "setHintMsg": lambda msg: None,
            },
            "arrangement": {"addAutoTimeMarker": lambda t, n: fl.markers.append((t, n))},
        }
        for name, attrs in modules.items():
            mod = types.ModuleType(name)
            for key, value in attrs.items():
                setattr(mod, key, value)
            sys.modules[name] = mod


def load_script(fl):
    fl.install()
    if SCRIPT_DIR not in sys.path:
        sys.path.insert(0, SCRIPT_DIR)
    if "device_AutioEngineer" in sys.modules:
        del sys.modules["device_AutioEngineer"]
    return importlib.import_module("device_AutioEngineer")


class Event:
    def __init__(self, text):
        self.sysex = bytes([0xF0, 0x7D, 0x41, 0x45]) + text.encode("ascii") + bytes([0xF7])
        self.handled = False


def messages(fl):
    out = []
    for data in fl.sent:
        assert data[:4] == bytes([0xF0, 0x7D, 0x41, 0x45]) and data[-1] == 0xF7
        assert all(b < 0x80 for b in data[1:-1]), "SysEx bytes must be 7-bit"
        out.append(data[4:-1].decode("ascii"))
    return out


class NonSysex:
    """A note or CC event: has no sysex data."""
    sysex = None
    handled = False


class BridgeTests(unittest.TestCase):
    def setUp(self):
        self.fl = FakeFL()
        self.script = load_script(self.fl)

    def send(self, text):
        event = Event(text)
        self.script.OnSysEx(event)
        self.assertTrue(event.handled)

    def idle(self, n=1, ticks=12):
        for _ in range(n):
            self.fl.advance(ticks)
            self.script.OnIdle()

    def test_hello_reports_version_and_armed_track(self):
        self.send("hello")
        msgs = messages(self.fl)
        hello = [m for m in msgs if m.startswith("hello|")][0]
        _, f = self.script.decode(hello)
        self.assertEqual(f["major"], "26")
        self.assertEqual(f["ppq"], "96")
        state = [m for m in msgs if m.startswith("state|")][0]
        _, s = self.script.decode(state)
        self.assertEqual(s["armed"], "3:Lead Vox")
        self.assertEqual(s["tempo"], "140.0")

    def test_ignores_other_sysex(self):
        event = types.SimpleNamespace(sysex=bytes([0xF0, 0x43, 0x10, 0xF7]), handled=False)
        self.script.OnSysEx(event)
        self.assertFalse(event.handled)

    def test_sysex_is_taken_in_on_midi_in(self):
        event = Event("hello")
        self.script.OnMidiIn(event)
        self.assertTrue(event.handled)
        self.assertTrue(any(m.startswith("hello|") for m in messages(self.fl)))
        note = NonSysex()
        self.script.OnMidiIn(note)
        self.assertFalse(note.handled)

    def test_state_reports_how_many_app_messages_fl_heard(self):
        self.send("hello")
        self.send("pos|ticks=0")
        self.script.OnIdle()
        self.fl.sent.clear()
        for _ in range(60):
            self.script.OnIdle()
        _, s = self.script.decode([m for m in messages(self.fl) if m.startswith("state|")][-1])
        self.assertEqual(s["heard"], "2")

    def test_own_messages_looping_back_are_ignored(self):
        # FL puts the "to FL" output on our port, so everything we send comes back.
        self.send("hello")
        echoes = messages(self.fl)
        self.fl.sent.clear()
        for text in echoes:
            self.send(text)
        self.assertEqual(messages(self.fl), [])  # no reply, so no loop
        self.assertEqual(self.script.bridge.heard, 1)
        self.assertGreaterEqual(self.script.bridge.echoes, 2)

    def test_init_works_without_output_port(self):
        self.fl.assigned = False
        self.script.OnInit()  # prints a hint, must not raise

    def test_arm_change_is_reported(self):
        self.script.OnIdle()
        self.fl.sent.clear()
        self.fl.armed = set()
        self.script.OnIdle()
        _, s = self.script.decode(messages(self.fl)[-1])
        self.assertEqual(s["armed"], "")

    def test_one_take_records_until_artist_stops(self):
        self.send("take|id=t1|start=384|marker=AE Take 1")
        self.assertEqual(self.fl.loop_mode, 1, "switches FL to song mode")
        self.assertTrue(self.fl.playing and self.fl.recording)
        self.assertEqual(self.fl.markers, [(384, "AE Take 1")])
        self.idle(10)
        self.fl.stop()  # artist hits stop in FL
        self.script.OnIdle()
        self.assertFalse(self.fl.recording, "record mode is switched back off")
        done = [m for m in messages(self.fl) if m.startswith("done|")]
        self.assertEqual(len(done), 1)
        _, f = self.script.decode(done[0])
        self.assertEqual((f["id"], f["kind"], f["reason"]), ("t1", "take", "stopped"))
        self.assertEqual(self.fl.recorded_ranges[0][0], 384)

    def test_punch_dropin_records_only_between_points(self):
        bar = 96 * 4
        self.send("punch|id=p1|start=%d|end=%d|preroll=%d|method=dropin" % (8 * bar, 10 * bar, bar))
        self.assertTrue(self.fl.playing)
        self.assertFalse(self.fl.recording, "pre-roll plays without recording")
        self.assertEqual(self.fl.pos, 7 * bar)
        self.idle(200)  # 200 * 12 ticks = 6.25 bars, well past the punch-out
        self.assertFalse(self.fl.playing, "stops at the punch-out")
        self.assertEqual(len(self.fl.recorded_ranges), 1)
        rec_from, rec_to = self.fl.recorded_ranges[0]
        self.assertTrue(8 * bar <= rec_from < 8 * bar + 12)
        self.assertTrue(10 * bar <= rec_to < 10 * bar + 12)
        _, f = self.script.decode([m for m in messages(self.fl) if m.startswith("done|")][0])
        self.assertEqual(f["reason"], "end")

    def test_punch_preroll_method_records_from_rollback(self):
        bar = 96 * 4
        self.send("punch|id=p2|start=%d|end=%d|preroll=%d|method=preroll" % (4 * bar, 5 * bar, 2 * bar))
        self.assertTrue(self.fl.recording)
        self.idle(200)
        rec_from, _ = self.fl.recorded_ranges[0]
        self.assertEqual(rec_from, 2 * bar)

    def test_stop_command_cancels_everything(self):
        self.send("take|id=t2|start=0")
        self.send("stop")
        self.assertFalse(self.fl.playing or self.fl.recording)

    def test_names_are_cleaned_for_the_wire(self):
        self.fl.names[3] = "Vox|Lead=1;é"
        self.script.OnIdle()
        _, s = self.script.decode([m for m in messages(self.fl) if m.startswith("state|")][-1])
        self.assertEqual(s["armed"], "3:Vox Lead 1 ?")

    def test_bad_command_reports_error_instead_of_crashing(self):
        sys.modules["transport"].setSongPos = None  # simulate an API change
        self.send("pos|ticks=10")
        self.assertTrue(any(m.startswith("error|") for m in messages(self.fl)))


if __name__ == "__main__":
    unittest.main()
