"""Tests for the FL Studio bridge script, run against a fake FL Studio.

Run:  python -m unittest discover -s fl-script/tests
"""
import importlib
import math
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
        self.vol = {i: 0.8 for i in range(127)}
        self.pan = {}
        self.muted = set()
        self.solo = set()
        self.width = {}
        self.tempo = 140000
        self.api = 36
        self.eq = {}  # (track, band) -> [gain, freq] as 0-1 knobs
        self.eq_stuck = False
        self.rack = ["Kick", "Clap", "Hat", "808"]
        self.pattern = 1
        self.pattern_names = {1: "Melody"}
        self.grid = {}  # (pattern, channel, step) -> {param: value}
        self.slot_mix = {}
        self.plugs = {(3, 0): ("Vintage Comp", [  # (mixer track, slot) -> name, [[control, position, reading], ...]
            ["Threshold", 1.0, lambda v: "%.1f dB" % (v * 60 - 60)],
            ["", 0.0, lambda v: ""],
            ["Attack", 0.5, lambda v: "%.2f ms" % (100 * 0.001 ** v)],  # turns down as it goes up
            ["Mystery", 0.5, lambda v: ""],
            ["Ratio", 0.0, lambda v: "%.1f:1" % (1 + 19 * v)],
        ])}
        self.late = 0  # idles before a move is carried out: FL 2026 isn't instant
        self.moves = []  # [idles left, move]
        self.stuck_empty = False  # findFirstNextEmptyPat that stays where it is

    def db(self, i):
        # A different curve from the script's guess, to prove it corrects itself.
        return -200.0 if self.vol[i] <= 0 else round(55 * math.log10(self.vol[i] / 0.8), 2)

    def knob(self, i, band):
        return self.eq.setdefault((i, band), [0.5, 0.3])

    def rec_event(self, event, value, flags):
        if event >= 1000:  # a mixer slot's mix knob
            if flags != 4:
                self.slot_mix[event] = value
            return self.slot_mix.get(event, 12800)
        assert (event, flags) == (5, 3)
        self.tempo = value

    def find_empty(self, flags):
        if self.stuck_empty:
            return
        n = 1
        while n in self.pattern_names or any(k[0] == n for k in self.grid):
            n += 1
        self.pattern = n

    def set_bit(self, ch, step, on):
        key = (self.pattern, ch, step)
        if on:
            self.grid.setdefault(key, {})
        else:
            self.grid.pop(key, None)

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

    def tick(self):
        for move in self.moves:
            move[0] -= 1
        while self.moves and self.moves[0][0] <= 0:
            self.moves.pop(0)[1]()

    def later(self, setter):
        def call(*args):
            if self.late and args[-1:] != (4,):  # 4 is REC_GetValue: only asks
                self.moves.append([self.late, lambda: setter(*args)])
                return None
            return setter(*args)
        return call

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
                "getTrackPluginId": lambda i, s: ((i << 6) + s) << 16,
                "isTrackArmed": lambda i: i in fl.armed,
                "getTrackName": lambda i: fl.names.get(i, "Insert %d" % i),
                "getCurrentTempo": lambda: fl.tempo,
                "getTrackStereoSep": lambda i: fl.width.get(i, 0.0),
                "setTrackStereoSep": lambda i, v: fl.width.__setitem__(i, v),
                "getEqBandCount": lambda: 3,
                "getEqGain": lambda i, b, mode=0: (fl.knob(i, b)[0] - 0.5) * 36 if mode else fl.knob(i, b)[0],
                "setEqGain": lambda i, b, v: None if fl.eq_stuck else fl.knob(i, b).__setitem__(0, v),
                "getEqFrequency": lambda i, b, mode=0: 20 * 1000 ** fl.knob(i, b)[1] if mode else fl.knob(i, b)[1],
                "setEqFrequency": lambda i, b, v: fl.knob(i, b).__setitem__(1, v),
                "getTrackVolume": lambda i, mode=0: fl.db(i) if mode else fl.vol[i],
                "setTrackVolume": lambda i, v: fl.vol.__setitem__(i, v),
                "getTrackPan": lambda i: fl.pan.get(i, 0.0),
                "setTrackPan": lambda i, v: fl.pan.__setitem__(i, v),
                "isTrackMuted": lambda i: i in fl.muted,
                "muteTrack": lambda i, v=-1: (fl.muted.add if v else fl.muted.discard)(i),
                "isTrackSolo": lambda i: i in fl.solo,
                "soloTrack": lambda i, v=-1: (fl.solo.add if v else fl.solo.discard)(i),
            },
            "channels": {
                "channelCount": lambda: len(fl.rack),
                "getChannelName": lambda i: fl.rack[i],
                "getChannelType": lambda i: 0,
                "getGridBit": lambda i, step: (fl.pattern, i, step) in fl.grid,
                "setGridBit": fl.set_bit,
                "setStepParameterByIndex": lambda i, pat, step, param, v: fl.grid[(pat, i, step)].__setitem__(param, v),
            },
            "plugins": {
                "isValid": lambda i, s=-1: (i, s) in fl.plugs,
                "getPluginName": lambda i, s=-1: fl.plugs[(i, s)][0],
                "getParamCount": lambda i, s=-1: 4240,
                "getParamName": lambda p, i, s=-1: fl.plugs[(i, s)][1][p][0] if p < len(fl.plugs[(i, s)][1]) else "",
                "getParamValue": lambda p, i, s=-1: fl.plugs[(i, s)][1][p][1],
                "setParamValue": lambda v, p, i, s=-1: fl.plugs[(i, s)][1][p].__setitem__(1, v),
                "getParamValueString": lambda p, i, s=-1: fl.plugs[(i, s)][1][p][2](fl.plugs[(i, s)][1][p][1]),
            },
            "patterns": {
                "patternNumber": lambda: fl.pattern,
                "jumpToPattern": lambda n: setattr(fl, "pattern", n),
                "findFirstNextEmptyPat": fl.find_empty,
                "getPatternName": lambda n: fl.pattern_names.get(n, "Pattern %d" % n),
                "setPatternName": lambda n, name: fl.pattern_names.__setitem__(n, name),
            },
            "general": {"getVersion": lambda: fl.api, "getRecPPQ": lambda: fl.ppq, "processRECEvent": fl.rec_event},
            "midi": {"REC_Tempo": 5, "REC_Control": 1, "REC_UpdateControl": 2, "REC_GetValue": 4, "REC_Plug_MixLevel": 1000},
            "ui": {
                "getVersion": lambda mode=4: {0: 26, 1: 1, 4: "Producer Edition v26.1.6"}.get(mode, 0),
                "setHintMsg": lambda msg: None,
                "getFocusedFormCaption": lambda: "Vintage Comp (Insert 3)",
                "getFocusedPluginName": lambda: "Vintage Comp",
                "getFocusedFormID": lambda: 3 * 4194304,
                "getHintMsg": lambda: "Threshold | -12 dB",
            },
            "arrangement": {"addAutoTimeMarker": lambda t, n: fl.markers.append((t, n))},
        }
        for name, attrs in modules.items():
            mod = types.ModuleType(name)
            for key, value in attrs.items():
                moves = name in ("mixer", "plugins") and key.startswith(("set", "mute", "solo"))
                setattr(mod, key, fl.later(value) if moves or key == "processRECEvent" else value)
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
            self.fl.tick()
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

    # -- plugins ---------------------------------------------------------------

    def turn(self, param, name, how):
        return self.did("turnknob|id=1|index=3|slot=0|plugin=Vintage Comp|param=%d|name=%s|%s" % (param, name, how))

    def test_plugins_and_their_controls_are_listed(self):
        self.send("getplugins")
        _, f = self.script.decode([m for m in messages(self.fl) if m.startswith("plugins|")][0])
        self.assertEqual(f["i00"], "3:0:Vintage Comp")
        r = self.did("knobs|id=1|index=3|slot=0|plugin=Vintage Comp|from=0")
        self.assertEqual(r["k00"], "0:1.00000:0.0 dB:Threshold")
        self.assertEqual(r["k03"], "4:0.00000:1.0 1:Ratio")
        self.assertEqual(r["next"], "-1")
        self.assertEqual(self.did("knobs|id=1|index=3|slot=0|plugin=Other|from=0")["ok"], "0")

    def test_a_plugin_control_goes_to_the_number_asked_for(self):
        self.assertEqual(self.turn(0, "Threshold", "goal=-18")["now"], "-18.0 dB")
        self.assertEqual(self.turn(4, "Ratio", "goal=4")["now"], "4.0 1".replace(" ", ":"))
        r = self.turn(2, "Attack", "goal=10")
        self.assertAlmostEqual(self.script.reading(r["now"]), 10, delta=0.2)
        self.turn(2, "Attack", "value=" + r["prev"])
        self.assertAlmostEqual(self.fl.plugs[(3, 0)][1][2][1], 0.5, places=4)

    def test_a_control_without_readings_or_out_of_reach_is_put_back(self):
        self.assertEqual(self.turn(3, "Mystery", "goal=3")["ok"], "0")
        self.assertEqual(self.fl.plugs[(3, 0)][1][3][1], 0.5)
        self.assertIn("1 to 20", self.turn(4, "Ratio", "goal=90")["message"])
        self.assertEqual(self.fl.plugs[(3, 0)][1][4][1], 0.0)
        self.assertEqual(self.turn(3, "Mystery", "by=0.1")["value"], "0.600000")
        self.assertEqual(self.turn(3, "Threshold", "by=0.1")["ok"], "0")

    def test_a_mixer_effect_can_be_turned_off_and_back(self):
        r = self.did("plugmix|id=1|index=3|slot=0|plugin=Vintage Comp|level=0")
        self.assertEqual((r["prev"], r["level"]), ("1.00000", "0.00000"))
        self.assertEqual(self.did("plugmix|id=1|index=3|slot=0|plugin=Vintage Comp|level=" + r["prev"])["level"], "1.00000")

    def test_it_tells_what_is_in_front(self):
        r = self.did("look|id=1")
        self.assertEqual((r["plugin"], r["index"], r["slot"]), ("Vintage Comp", "3", "0"))
        self.assertEqual(r["hint"], "Threshold   -12 dB")

    def test_readings(self):
        for text, want in (("1.2 kHz", 1200), ("0.5 s", 500), ("-inf dB", -200), ("4.0:1", 4), ("35 %", 35), ("On", None), ("-3,5 dB", -3.5)):
            self.assertEqual(self.script.reading(text), want, text)

    # -- mixer and patterns --------------------------------------------------

    def did(self, text):
        self.fl.sent.clear()
        self.send(text)
        for _ in range(400):  # 8 seconds, which is how long the app waits
            found = [m for m in messages(self.fl) if m.startswith("did|")]
            if found:
                break
            self.idle(ticks=0)
        self.idle(5, ticks=0)
        found = [m for m in messages(self.fl) if m.startswith("did|")]
        self.assertEqual(len(found), 1, "every order gets exactly one answer")
        return self.script.decode(found[0])[1]

    def test_lists_only_named_or_armed_tracks_in_chunks(self):
        for i in range(10, 40):
            self.fl.names[i] = "Stem:%d" % i
        self.fl.armed = {90}
        self.send("gettracks")
        parts = [self.script.decode(m)[1] for m in messages(self.fl) if m.startswith("tracks|")]
        items = [v for p in parts for k, v in sorted(p.items()) if k.startswith("i")]
        self.assertEqual(len(parts), int(parts[0]["parts"]))
        self.assertEqual(len(items), 33)  # master, lead vox, 30 stems, armed insert
        self.assertEqual(items[0], "0:0.0:0.00:0:Master")
        self.assertEqual(items[2], "10:0.0:0.00:0:Stem:10")
        self.assertTrue(items[-1].endswith("Insert 90"))
        self.assertTrue(all(len(m) < 1000 for m in messages(self.fl)))

    def test_nudge_lands_on_the_db_and_undo_restores_it(self):
        f = self.did("nudge|id=a|track=3|name=Lead Vox|db=2")
        self.assertEqual((f["ok"], f["id"]), ("1", "a"))
        self.assertAlmostEqual(self.fl.db(3), 2.0, delta=0.1)
        self.did("setvol|id=b|track=3|name=Lead Vox|value=" + f["prev"])
        self.assertAlmostEqual(self.fl.vol[3], 0.8, places=5)

    def test_nudge_stops_at_the_top_of_the_fader(self):
        self.assertEqual(self.did("nudge|id=a|track=3|db=40")["ok"], "1")
        self.assertEqual(self.fl.vol[3], 1.0)
        self.fl.vol[3] = 0
        self.assertEqual(self.did("nudge|id=a|track=3|db=3")["ok"], "0")

    def test_mixer_order_is_refused_when_the_track_changed(self):
        f = self.did("setmute|id=m|track=3|name=Old Name|on=1")
        self.assertEqual(f["ok"], "0")
        self.assertEqual(self.fl.muted, set())
        self.assertEqual(self.did("setpan|id=m|track=999|value=1")["ok"], "0")

    def test_mute_solo_pan_report_what_they_were(self):
        self.assertEqual(self.did("setmute|track=3|on=1")["prev"], "0")
        self.assertEqual(self.did("setmute|track=3|on=1")["prev"], "1")
        self.assertEqual(self.fl.muted, {3})
        self.did("setsolo|track=3|on=1")
        self.assertEqual(self.fl.solo, {3})
        self.did("setpan|track=3|value=-0.3")
        self.assertAlmostEqual(self.fl.pan[3], -0.3)

    def test_tempo_and_width_report_what_they_were(self):
        self.assertEqual(self.did("settempo|bpm=92.5"), {"ok": "1", "id": "", "prev": "140.000", "bpm": "92.500"})
        self.assertEqual(self.did("settempo|bpm=9000")["ok"], "0")
        self.fl.recording = True
        self.assertEqual(self.did("settempo|bpm=100")["ok"], "0")
        self.did("setwidth|track=3|value=0.3")
        self.assertAlmostEqual(self.fl.width[3], 0.3)

    def test_eq_lands_on_db_and_hz_and_goes_back(self):
        f = self.did("seteq|track=3|band=1|db=-3|hz=300")
        self.assertEqual((f["was"], f["db"]), ("0.0", "-3.0"))
        self.assertAlmostEqual(float(f["hz"]), 300, delta=3)
        self.did("puteq|track=3|band=1|gain=%s|freq=%s" % (f["prevgain"], f["prevfreq"]))
        self.assertEqual(self.fl.eq[(3, 1)], [0.5, 0.3])

    def test_eq_is_refused_on_old_fl_and_when_it_does_not_follow(self):
        self.fl.eq_stuck = True
        self.assertIn("put it back", self.did("seteq|track=3|band=1|db=-3|hz=300")["message"])
        self.assertEqual(self.fl.eq[(3, 1)], [0.5, 0.3])
        self.fl.api = 30
        self.assertEqual(self.did("seteq|track=3|band=1|db=-3")["ok"], "0")

    def test_beat_goes_into_an_empty_pattern_and_can_be_cleared(self):
        self.fl.grid[(1, 0, 0)] = {}
        pat = self.did("newpattern|name=AE Hook")["pat"]
        self.assertEqual(pat, "2")
        self.assertEqual(self.fl.pattern_names[2], "AE Hook")
        self.assertEqual(self.did("steps|pat=2|ch=3|name=808|hits=0:110:36 10:90:39 99:1 x")["count"], "2")
        self.assertEqual(self.fl.grid[(2, 3, 10)], {1: 90, 0: 39})
        self.did("clearsteps|pat=2|ch=3|name=808|hits=0:110:36 10:90:39")
        self.assertEqual(self.fl.grid, {(1, 0, 0): {}}, "the artist's own pattern is untouched")

    def test_beat_is_refused_without_an_empty_pattern_or_while_recording(self):
        self.fl.grid[(1, 0, 0)] = {}
        self.fl.stuck_empty = True
        self.assertEqual(self.did("newpattern|name=AE")["ok"], "0")
        self.assertEqual(self.fl.pattern_names[1], "Melody")
        self.fl.stuck_empty = False
        self.assertEqual(self.did("steps|pat=2|ch=0|name=Snare|hits=0")["ok"], "0")
        self.send("take|id=t|start=0")
        self.assertEqual(self.did("newpattern|name=AE")["ok"], "0")
        self.assertTrue(self.fl.recording, "the take keeps rolling")

    def test_play_pattern_switches_to_pattern_mode(self):
        self.fl.loop_mode = 1
        self.did("playpattern|pat=1")
        self.assertEqual((self.fl.loop_mode, self.fl.playing), (0, True))

    def test_new_answers_looping_back_are_ignored(self):
        self.send("gettracks")
        self.send("getchannels")
        self.send("setmute|track=3|on=1")
        echoes = messages(self.fl)
        self.fl.sent.clear()
        for text in echoes:
            self.send(text)
        self.assertEqual(messages(self.fl), [])

    def test_orders_wait_their_turn_and_each_gets_an_answer(self):
        self.fl.late = 2
        for n in range(3):
            self.send("nudge|id=n%d|track=3|name=Lead Vox|db=-1" % n)
        self.idle(200, ticks=0)
        answers = [self.script.decode(m)[1] for m in messages(self.fl) if m.startswith("did|")]
        self.assertEqual([(a["id"], a["ok"]) for a in answers], [("n0", "1"), ("n1", "1"), ("n2", "1")])
        self.assertAlmostEqual(self.fl.db(3), -3.0, delta=0.2)

    def test_goes_quiet_when_the_app_closes_and_wakes_on_hello(self):
        self.send("hello")
        self.send("leave")
        self.fl.sent.clear()
        self.idle(200)
        self.assertEqual(messages(self.fl), [])
        self.send("hello")
        self.assertTrue(any(m.startswith("hello|") for m in messages(self.fl)))

    def test_a_take_still_ends_after_the_app_closes(self):
        self.send("take|id=t|start=0|end=384")
        self.send("leave")
        self.idle(100)
        self.assertFalse(self.fl.playing or self.fl.recording)


class LateBridgeTests(BridgeTests):
    """Everything again, on an FL that carries out each move a moment later, like FL 2026."""

    def setUp(self):
        super().setUp()
        self.fl.late = 3


if __name__ == "__main__":
    unittest.main()
