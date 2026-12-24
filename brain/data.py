"""Training data for Autio, AutioEngineer's own AI.

Every example is made here from hand-written sentence patterns: something an artist might
type, and what it means in a small "program" language that the app can carry out:

    "turn my vocal up a bit"  ->  VOL [my vocal] UP SMALL

{T} is a track, {N} a number, {K} a key; the model learns to point at those words instead of
memorising names, so it works with whatever the artist called their tracks.
(a|b|) picks one. Sentences in eval/ are never allowed into the training data.
"""

import random
import re
from pathlib import Path

HERE = Path(__file__).parent

NAMES = """vocal;vocals;my vocal;my vocals;lead;lead vocal;lead vocals;lead vox;vox;main vocal;main vox;voice;my voice;me;myself;mic;
rap vocal;singing;backing vocals;background vocals;bgvs;bgs;backgrounds;ad libs;adlibs;ad-libs;my ad libs;double;doubles;dub;dubs;vocal double;
double left;double right;left double;right double;other double;second double;first double;hook;hook vocal;hook doubles;verse vocal;verse;
harmony;harmonies;high harmony;low harmony;stack;stacks;choir;beat;instrumental;music;track;2 track;kick;kicks;kick drum;snare;snares;
clap;claps;hat;hats;hi hat;hi hats;hihats;open hat;open hats;closed hat;shaker;percs;perc;percussion;tom;toms;cymbals;crash;ride;rim;rimshot;
cowbell;drums;drum bus;drum loop;all the drums;808;808s;the sub;sub;sub bass;bass;bassline;bass guitar;reese;melody;main melody;counter melody;
piano;keys;rhodes;organ;guitar;guitars;acoustic guitar;electric guitar;strings;violin;violins;cello;brass;horns;trumpet;sax;flute;bells;
bell;pluck;plucks;arp;pad;pads;synth;synths;synth lead;lead synth;sample;samples;vocal chop;vocal chops;vocal sample;fx;riser;risers;
sweep;texture;vinyl;foley;reverb bus;delay bus;reverb send;master;mix bus;vocal bus;insert 5;insert 12;track 3""".replace("\n", "").split(";")

WORDS = """river ghost neon lucky midnight velvet stone tiger paper glass orange cobra jade winter echo mars lotus candy smoke dusty holy
ocean gold silver crystal blue red dark sky fire ice night dream star moon sun rain wild young rich big baby king queen angel devil
take intro outro final new old alt main extra wet dry left right one two high low soft loud mono stereo loop chop layer top""".split()

KEYS = [f"{n}{a}{m}" for n in "abcdefg" for a in ("", " sharp", " flat", "#", "b") for m in (" minor", " major", " min", " maj", "m", "")
        if not (m == "" and a == "")]

SMALL = "(a bit|a little|a little bit|a touch|a hair|a tad|slightly|just a bit|just a little|just a touch|a smidge|ever so slightly|a taste)"
BIG = "(a lot|way|a ton|a whole lot|a bunch|big time|much|heavy|a good amount)"
DB = "( db| dbs| decibels| dB|db)"
THE = "(the |my |that |)"

S = []  # (weight, sentence, meaning)


def add(meaning, lines, w=1.0):
    lines = [l.strip() for l in lines.strip().split("\n") if l.strip()]
    if meaning.split()[0] in ("MUTE", "UNMUTE", "SOLO", "UNSOLO", "TWEAK", "FLIP", "SAME", "UNDO", "PLAY", "WHO", "LYRICS", "GREET"):
        w *= 1.7
    for l in lines:
        S.append((w / len(lines), l, meaning))


for d, verbs, words, comp in (
    ("UP", "(turn|bring|push|raise|bump|boost|lift|crank|jack|move|pump|nudge|kick|take|put|get)", "up", "(louder|higher|hotter|more present)"),
    ("DOWN", "(turn|bring|push|pull|take|drop|move|nudge|duck|dial|knock|tone|get)", "(down|back)", "(quieter|lower|softer|less loud)"),
):
    one = {"UP": "(raise|boost|lift|bump|increase|crank)", "DOWN": "(lower|drop|reduce|decrease|cut|duck|dip|soften)"}[d]
    more = {"UP": "more", "DOWN": "less"}[d]
    add(f"VOL @T {d} @N", f"""
        {verbs} {THE}{{T}} {words} {{N}}{DB}
        {verbs} {THE}{{T}} {words} (by |like |by like |about |maybe |another ){{N}}{DB}
        {verbs} {words} {THE}{{T}} (by |like |about |){{N}}{DB}
        {verbs} {THE}{{T}} {words} (by |like |){{N}}
        {one} {THE}{{T}} (by |like |by about |about |){{N}}({DB}|)
        {THE}{{T}} {words} (by |){{N}}({DB}|)
        {THE}{{T}} (should|could|needs to|can|has to|gotta) (come|go|be) {words} (by |like |about |maybe |){{N}}({DB}|)
        make {THE}{{T}} {{N}}{DB} {comp}
        (i want|i need|i'd like|give me) {THE}{{T}} {{N}}{DB} {comp}
        {{N}}{DB} {more} (of |on |){THE}{{T}}
    """, 2.2)
    add(f"VOL @T {d} MED", f"""
        {verbs} {THE}{{T}} {words}
        {verbs} {words} {THE}{{T}}
        {verbs} {THE}{{T}} {words} (a couple|a few|some){DB}
        {one} {THE}{{T}}
        {one} {THE}{{T}} (a couple|a few|some)({DB}|)
        {THE}{{T}} {words}
        {THE}{{T}} (should|could|needs to|need to|can|has to|gotta) (come|go|be) {words}
        {THE}{{T}} (should|could|needs to|need to|can|has to|gotta) be {comp}
        make {THE}{{T}} {comp}
        (can|could) {THE}{{T}} be {comp}
        (i want|i need|i'd like|get) {THE}{{T}} {comp}
        {more} {{T}}
        (give me|i need|i want|gimme|let me get) {more} (of |){THE}{{T}}
        {more} (of |){THE}{{T}} (in the headphones|in my ears|in the cans|in the mix|in my headphones|)
        not enough {{T}}
    """ if d == "UP" else f"""
        {verbs} {THE}{{T}} {words}
        {verbs} {words} {THE}{{T}}
        {verbs} {THE}{{T}} {words} (a couple|a few|some){DB}
        {one} {THE}{{T}}
        {one} {THE}{{T}} (a couple|a few|some)({DB}|)
        {THE}{{T}} {words}
        {THE}{{T}} (should|could|needs to|need to|can|has to|gotta) (come|go|be) {words}
        {THE}{{T}} (should|could|needs to|need to|can|has to|gotta) be {comp}
        make {THE}{{T}} {comp}
        (can|could) {THE}{{T}} be {comp}
        (i want|i need|i'd like|get) {THE}{{T}} {comp}
        {more} {{T}}
        (give me|i need|i want|gimme) {more} (of |){THE}{{T}}
        {more} (of |){THE}{{T}} (in the headphones|in my ears|in the mix|)
        (ease|back) off {THE}{{T}}
    """, 3)
    for size, sw in (("SMALL", SMALL), ("BIG", BIG)):
        pre = "(a little|a bit|slightly|a touch)" if size == "SMALL" else "(way|a lot|much|so much)"
        add(f"VOL @T {d} {size}", f"""
            {verbs} {THE}{{T}} {words} {sw}
            {verbs} {THE}{{T}} {pre} {words}
            {verbs} {words} {THE}{{T}} {sw}
            {one} {THE}{{T}} {sw}
            {THE}{{T}} {words} {sw}
            {THE}{{T}} (should|could|needs to|need to|can|has to) (come|go|be) {words} {sw}
            {THE}{{T}} (should|could|needs to|need to|can) be {pre} {comp}
            make {THE}{{T}} {pre} {comp}
            (i want|i need|i'd like|get) {THE}{{T}} {pre} {comp}
            {pre} {more} (of |){THE}{{T}}
            (give me|i need|i want|gimme) {pre} {more} (of |){THE}{{T}}
        """, 1.6 if size == "SMALL" else 1.1)
        add(f"VOL IT {d} {size}", f"""
            {verbs} (it|that|this) {words} {sw}
            {verbs} (it|that|this) {pre} {words}
            make (it|that) {pre} {comp}
            {one} (it|that) {sw}
        """, 0.35)
    add(f"VOL IT {d} MED", f"""
        {verbs} (it|that|this|them) {words}
        make (it|that|them) {comp}
        {one} (it|that|them)
    """, 0.35)
    add(f"VOL IT {d} @N", f"""
        {verbs} (it|that|this) {words} (by |like |){{N}}({DB}|)
        {one} (it|that) (by |){{N}}({DB}|)
    """, 0.3)
    add(f"VOL @T {d} MED ; VOL @U {d} MED", f"""
        {verbs} {THE}{{T}} and {THE}{{U}} {words}
        {verbs} {words} {THE}{{T}} and {THE}{{U}}
        make {THE}{{T}} and {THE}{{U}} {comp}
        {more} {{T}} and {{U}}
    """, 0.4)

add("VOL @T DOWN MED", f"""
    (i need|i want|turn|get|make|put) {THE}{{T}} (lower|down|quieter|softer) (when|while) i'm (rapping|singing|recording|on|spitting|doing my verse)
    {THE}{{T}} (lower|down) (while|when|under) i (rap|sing|record|talk)
""", 0.4)
add("VOL @T UP BIG", f"""
    crank {THE}{{T}}
    crank up {THE}{{T}}
    turn {THE}{{T}} all the way up
    blast {THE}{{T}}
""", 0.3)
add("VOL @T DOWN @N", f"""
    (take|knock|shave|cut|get|pull|drop) {{N}}({DB}|) (off|off of|from|out of) {THE}{{T}}
""", 0.7)
add("VOL @T UP @N", f"(add|give|put) {{N}}({DB}|) (to|on|onto) {THE}{{T}}\ngive {THE}{{T}} {{N}}{DB}", 0.5)
add("VOL @T UP MED ; VOL @U DOWN MED", f"""
    more {{T}} less {{U}}
    more {{T}} and less {{U}}
    {THE}{{T}} up {THE}{{U}} down
    turn {THE}{{T}} up and {THE}{{U}} down
""", 0.4)
add("VOL @T DOWN MED ; VOL @U UP MED", f"""
    less {{T}} and more {{U}}
    {THE}{{T}} down and {THE}{{U}} up
    turn {THE}{{T}} down and {THE}{{U}} up
""", 0.4)

add("MUTE @T", f"""
    (mute|kill|silence|drop out|shut off|turn off|cut off|cut out|switch off|remove|lose|get rid of|take away|take out|hide|bypass) {THE}{{T}}
    (turn|shut|cut|switch|take) {THE}{{T}} (off|out)
    no {{T}}
    (i don't want to|i don't wanna|don't let me) hear {THE}{{T}}
    (kill|mute|cut) {THE}{{T}} (for a sec|for now|for a minute|for a second|real quick)
    take {THE}{{T}} out (for now|of the mix|for a second)
    let me hear it without {THE}{{T}}
    everything (but|except|without|minus) {THE}{{T}} (muted|off)?
""".replace("\n    everything (but|except|without|minus) {THE}{{T}} (muted|off)?", ""), 1.7)
add("MUTE IT", "(mute|kill|silence|lose|cut) (it|that|this|them)\nturn (it|that) off\ntake (it|that) out", 0.3)
add("UNMUTE @T", f"""
    unmute {THE}{{T}}
    un-mute {THE}{{T}}
    (bring|turn|put|get) {THE}{{T}} back (on|in|up)
    (bring|turn|put) back (on |in |){THE}{{T}}
    (turn|switch) {THE}{{T}} on
    turn on {THE}{{T}}
    let {THE}{{T}} back in
    add {THE}{{T}} back (in|)
    i (want|wanna|need to) hear {THE}{{T}} again
""", 1.1)
add("UNMUTE IT", "unmute (it|that|them)\nbring (it|that|them) back (in|)\nturn (it|that) back on", 0.25)
add("SOLO @T", f"""
    solo {THE}{{T}}
    (let me|lemme|i want to|i wanna|i need to|can i) (hear|listen to) (just|only) {THE}{{T}}
    (just|only) {THE}{{T}}
    (let me|lemme|i want to|i wanna) hear {THE}{{T}} (by itself|alone|on its own|only|solo|solo'd|soloed)
    play (just|only) {THE}{{T}}
    (mute|kill|cut|silence|turn off|drop) (everything|everything else|all|it all|the rest) (but|except|except for|besides|other than) {THE}{{T}}
    isolate {THE}{{T}}
    i (just|only) (want|wanna|want to) hear {THE}{{T}}
    put {THE}{{T}} (on|in) solo
""", 1.4)
add("UNSOLO @T", f"""
    unsolo {THE}{{T}}
    un-solo {THE}{{T}}
    take {THE}{{T}} (out of|off) solo
    (take|turn) (the |)solo off (of |){THE}{{T}}
    turn off (the |)solo on {THE}{{T}}
    stop soloing {THE}{{T}}
""", 0.6)
add("MUTE @T ; MUTE @U", f"(mute|kill|cut|take out|turn off) {THE}{{T}} and {THE}{{U}}\nno {{T}} and no {{U}}", 0.4)
add("UNMUTE @T ; UNMUTE @U", f"unmute {THE}{{T}} and {THE}{{U}}\nbring {THE}{{T}} and {THE}{{U}} back in", 0.2)

for side, o in (("LEFT", "left"), ("RIGHT", "right")):
    pv = "(pan|move|put|push|shift|place|slide|throw|send|set)"
    ear = f"({o}|the {o}|the {o} side|my {o}|the {o} ear)"
    add(f"PAN @T {side} MED", f"""
        pan {THE}{{T}} {o}
        {pv} {THE}{{T}} (to|on|over to|in|onto) {ear}
        pan {THE}{{T}} (over |out |)(to the |){o}
        (i want|i'd like|have|get) {THE}{{T}} (on|in|to) {ear}
        {THE}{{T}} (to|on|in) {ear}
    """, 0.75)
    add(f"PAN @T {side} SMALL", f"""
        {pv} {THE}{{T}} {SMALL} (to the |to |){o}
        {pv} {THE}{{T}} (to the |to |){o} {SMALL}
        {THE}{{T}} {SMALL} (to the |){o}
        {pv} {THE}{{T}} (over |)to {ear} {SMALL}
        {pv} {THE}{{T}} (off center|off to) (to the |the |){o}
    """, 0.5)
    add(f"PAN @T {side} BIG", f"""
        {pv} {THE}{{T}} (hard|all the way|fully|completely|way|far|full) (over |)(to the |to |){o}
        hard pan {THE}{{T}} {o}
        {THE}{{T}} (hard|all the way|full) {o}
        {pv} {THE}{{T}} (to the |){o} (all the way|hard|fully)
    """, 0.45)
    add(f"PAN @T {side} @N", f"""
        {pv} {THE}{{T}} {{N}}( percent|%| %|) (to the |){o}
        {pv} {THE}{{T}} (to the |over to the |){o} (by |like |about |){{N}}( percent|%| %|)
        {THE}{{T}} {{N}}( percent|%|) (to the |){o}
        {THE}{{T}} {o} {{N}}( percent|%|)
    """, 0.6)
    add(f"PAN IT {side} MED", f"(pan|move|put|push) (it|that) (to the |){o}", 0.12)
add("PAN @T CENTER", f"""
    center {THE}{{T}}
    (pan|move|put|bring|place|set|keep) {THE}{{T}} (back |)(to|in|at) (the |)(center|middle|centre)
    (pan|put|bring) {THE}{{T}} (back |)(dead |right |up the |)(center|middle)
    {THE}{{T}} (in|down|up|to) the (middle|center)
    (reset|zero) the pan on {THE}{{T}}
    unpan {THE}{{T}}
""", 0.8)
add("PAN @T LEFT MED ; PAN @U RIGHT MED", f"""
    pan {THE}{{T}} left and {THE}{{U}} right
    (put|move) {THE}{{T}} on the left and {THE}{{U}} on the right
    {THE}{{T}} left {THE}{{U}} right
""", 0.3)
add("PAN @T RIGHT MED ; PAN @U LEFT MED", f"""
    pan {THE}{{T}} right and {THE}{{U}} left
    (put|move) {THE}{{T}} on the right and {THE}{{U}} on the left
""", 0.3)

SEC = {
    "SEC_HOOK": "(hook|chorus)", "SEC_VERSE": "(verse|rap part)", "SEC_VERSE1": "(first verse|verse 1|verse one|1st verse)",
    "SEC_VERSE2": "(second verse|verse 2|verse two|2nd verse)", "SEC_VERSE3": "(third verse|verse 3|verse three)",
    "SEC_BRIDGE": "bridge", "SEC_INTRO": "intro", "SEC_OUTRO": "outro", "SEC_PREHOOK": "(pre hook|prehook|pre-hook|pre chorus|prechorus)",
}
WANT = "(i want to|i wanna|i need to|i gotta|let me|lemme|let's|can we|we should|i'd like to|gonna|i'm gonna)"
FIX = "(redo|fix|do over|rerecord|re-record|punch|punch in|punch in on|retake|replace|patch|patch up|clean up|do another|recut|try again on|get another take on|go back over)"
BAD = "(messed up|screwed up|fumbled|botched|didn't like|don't like|hate|mumbled|slurred|was off on|tripped over|choked on|blew)"
for sec, w in SEC.items():
    k = 2 if sec in ("SEC_HOOK", "SEC_VERSE", "SEC_VERSE2") else 0.8
    add(f"PUNCH {sec}", f"""
        {WANT} {FIX} (the |my |that |){w}
        {WANT} do (the |my |that ){w} (again|over|one more time)
        {FIX} (the |my |that |){w}
        i {BAD} (the |my |that |some words in the |a line in the |the end of the |the start of the ){w}
        punch me in (on|at|for|to) (the |){w}
        punch (the |){w}
        (the |my ){w} (needs another take|wasn't good|sounded off|has to be redone|needs work|was trash|needs to be redone)
        {WANT} {FIX} the (last|first) (line|part|word|two lines|4 bars|2 bars|bar) of (the |my ){w}
    """, 0.3 * k)
    add(f"START {sec}", f"""
        (start|start me|take me|take it|begin|go|pick it up|run it|drop me|put me) (from|at|in at|off at) (the |)(top of |start of |beginning of |){w}
        (set|line) me up (at|for|from) (the |)(top of |start of |beginning of |){w}
        {WANT} (start|begin|go|come in) (from|at|on) (the |)(top of |start of |){w}
    """, 0.22 * k)
    add(f"STYLE ONETAKE ; START {sec}", f"""
        {WANT} (do|run|record|rap|sing|knock out|get) the (whole |entire |full |){w} (in one take|in one go|all the way through|straight through|in one shot|non stop|no stops)
        one take (on|for|of) the (whole |){w}
    """, 0.12 * k)
add("PUNCH @N", f"""
    punch (me |)(in |)(at |on |from |)bar {{N}}
    {FIX} bar {{N}}
    {WANT} {FIX} (the line at |the part at |)bar {{N}}
    {WANT} punch (in |)(at |on |)(bar |){{N}}
    i {BAD} bar {{N}}
    i {BAD} the (line|part|word) (at|on|in) bar {{N}}
    set (the |my |)punch (in |)(to|at) (bar |){{N}}
""", 1)
add("PUNCH @N TO @M", f"""
    punch (me |)(in |)(at |on |from |)(bar |bars ){{N}} (to|through|until|till|-|and out at|out at) (bar |){{M}}
    {FIX} (bar |bars |from bar ){{N}} (to|through|until|till|thru|-) (bar |){{M}}
    {WANT} {FIX} (bar |bars |from bar |from ){{N}} (to|through|until|till|thru|-) (bar |){{M}}
    i {BAD} (bar |bars |from bar ){{N}} (to|through|thru|-) (bar |){{M}}
    set (the |my |)punch (from |to |for |)(bar |bars |){{N}} (to|through|-) {{M}}
    {{N}} to {{M}} (needs a redo|again)
""", 1)
add("PUNCH @N FOR @M", f"""
    punch (me |)(in |)(at |on |from |)bar {{N}} for {{M}} (bars|bar)
    {FIX} {{M}} bars (from|at|starting at|starting from) bar {{N}}
    {WANT} (punch|punch in|redo|fix) {{M}} bars (from|at|starting at) (bar |){{N}}
    punch in at (bar |){{N}} (and go |)for {{M}} (bars|bar)
""", 0.8)
SW = "(switch to|use|go to|go back to|put me in|let's do|change to|set it to|try|)"
add("STYLE ONETAKE", f"""
    {SW} one take (it |)(mode|style|)
    {WANT} (do|record|rap|get|run|knock out|lay) (it|this|the song|the whole thing|the entire song|the full song|everything|the track) (in one take|in one go|all in one take|straight through|top to bottom|all the way through|non stop|without stopping)
    (no|without) (stopping|stops|punches|punch ins)
    (record|run) (it|everything) top to bottom
""", 0.8)
add("STYLE PUNCHIN", f"""
    {SW} punch(-| |)in(s|) (mode|style|)
    {WANT} (do|record|go|build) (it|this|the song|my verse) (line by line|in pieces|piece by piece|one line at a time|bar by bar|a few bars at a time)
    {WANT} (punch in|do punch ins)
    line by line
""", 0.6)
add("START @N", f"""
    (start|start me|take me|begin|go|pick it up|run it|drop me|put me|set me up|line me up) (from|at|in at|on) bar {{N}}
    {WANT} (start|begin|come in|go) (from|at|on|in at) bar {{N}}
    (set |move |)(the |my |)(start|take start|start point) (to |at |)bar {{N}}
    i come in (at|on) bar {{N}}
""", 0.9)
add("PREROLL @N", f"""
    (set |make |change |)(the |my |)(pre roll|preroll|pre-roll|count in|countin|count-in|lead in|run up|runway) (to |be |of |at |){{N}} (bars|bar|)
    (give me|gimme|i need|i want|let me get|can i get) (a |){{N}} (bar|bars) (of |)(pre roll|preroll|pre-roll|count in|lead in|runway|run up|warning)
    (give me|gimme|i need|i want|play|roll) {{N}} (bar|bars) (before|ahead of) (i come in|the punch|i start|me|recording|my part)
    {{N}} (bar|bars) (pre roll|preroll|count in|lead in)
    (give me|i need|i want) a (longer|shorter|bigger) (count in|pre roll|lead in) (like |of |maybe |about |){{N}} bars
""", 0.9)
add("PREROLL ZERO", "(no|kill the|turn off the|get rid of the|without a|skip the|drop the) (pre roll|preroll|pre-roll|count in|lead in)\n(don't|do not) (count me in|give me a count in)\nstart right on the punch", 0.3)

# ---- beats
STYLES = {
    "TRAP": "(trap|atlanta trap|atl)", "DRILL": "(drill|uk drill|ny drill|new york drill|chicago drill)", "BOOMBAP": "(boom bap|boombap|boom-bap|old school|90s|90s hip hop|old school hip hop|new york 90s)",
    "RNB": "(r&b|rnb|r and b|slow jam|r n b|soul)", "JERSEY": "(jersey|jersey club|club)", "HOUSE": "(house|deep house|four on the floor|dance)",
    "REGGAETON": "(reggaeton|dembow|latin|perreo)", "AFRO": "(afrobeats|afrobeat|afro|amapiano|afro pop)", "PHONK": "(phonk|memphis|drift phonk|memphis phonk)",
    "LOFI": "(lofi|lo-fi|lo fi|study|jazzhop)", "WESTCOAST": "(west coast|westcoast|g funk|g-funk|bay area|hyphy|la)", "PLUGG": "(plugg|pluggnb|rage|plug)", "ANY": "",
}
MOODS = {
    "DARK": "(dark|evil|sinister|scary|gloomy|spooky|menacing|ominous|creepy|villain)", "HARD": "(hard|hard hitting|aggressive|heavy|gritty|grimy|tough|nasty|angry|disgusting)",
    "CHILL": "(chill|smooth|laid back|mellow|relaxed|calm|soft|late night|vibey|gentle)", "BOUNCY": "(bouncy|groovy|funky|swingy|danceable|bouncing|playful)",
    "SAD": "(sad|emotional|heartbreak|melancholy|painful|lonely|depressing|pain)", "HYPE": "(hype|energetic|upbeat|high energy|crazy|turnt|lit|wild|epic|big|festival)",
    "SIMPLE": "(simple|basic|minimal|stripped down|clean|sparse|easy|bare)", "BUSY": "(busy|complex|complicated|fast|detailed|intricate)",
}
MAKE = "(make|build|cook|cook up|give|create|lay down|write|program|do|whip up|come up with|start|craft|drop|get|put together)"
B = "(beat|drums|drum pattern|drum loop|loop|groove|pattern|rhythm|instrumental|bounce)"


def beats():
    for sid, sw in STYLES.items():
        for mood in [None, None, None] + list(MOODS):
            mw = MOODS[mood] + " " if mood else ""
            s = sw + " " if sw else ""
            if sid == "ANY" and not mood:
                w, names = 1.3, [("", "")]
            else:
                w, names = (0.3 if sid == "ANY" else 0.09), [(mw, s), (s, mw)] if s and mw else [(mw, s)]
            m = f"BEAT {sid}" + (f" {mood}" if mood else "")
            for a, b in names:
                st = f"(a |some |me a |me some |me |an |){a}{b}"
                w2 = w / len(names)
                add(m, f"""
                    {MAKE} {st}{B}
                    (i need|i want|i'd like|let me get|gimme|can i get|let's do|let's make|i'm looking for) (a |some |an |){a}{b}{B}
                    (something|a beat|drums|some drums) (that's |thats |that sounds |that feels |){a}{b}
                    {MAKE} (me |)(something|a beat) {a}{b}
                    {a}{b}{B}
                """ if (a or b) else f"""
                    {MAKE} (me |)(a |some |the |)(new |){B}
                    (i need|i want|let me get|gimme|can i get|let's make|help me with) (a |some |the |)(new |fresh |){B}
                    {MAKE} (me |)(a |some |)(new |){B} (to rap on|to rap over|to sing on|for this song|for the hook|for my verse|for me)
                    (hit|bless) me with (a |some |)(new |){B}
                """, w2)
                add(m + " KEY @K", f"{MAKE} {st}{B} in (the key of |){{K}}\n(i need|i want|let me get|gimme) (a |some |){a}{b}{B} in {{K}}\n{a}{b}{B} in {{K}}", w2 * 0.45)
                add(m + " BPM @B", f"{MAKE} {st}{B} (at|around|about|at like|at around) {{B}}( bpm|)\n(i need|i want|gimme) (a |some |){a}{b}{B} (at|around) {{B}}( bpm|)\n{MAKE} (me |)(a |){{B}} bpm {a}{b}{B}", w2 * 0.35)
                add(m + " KEY @K BPM @B", f"{MAKE} {st}{B} in {{K}} (at|around) {{B}}( bpm|)", w2 * 0.15)
    two = [(a, b) for a in MOODS for b in MOODS if a != b and {a, b} not in ({"SIMPLE", "BUSY"}, {"CHILL", "HARD"}, {"CHILL", "HYPE"}, {"SAD", "HYPE"})]
    order = list(MOODS)
    for a, b in two:
        m = " ".join(sorted((a, b), key=order.index))
        add(f"BEAT ANY {m}", f"{MAKE} (me |)(a |some |){MOODS[a]} (and |){MOODS[b]} {B}\n{MAKE} (me |)something {MOODS[a]} and {MOODS[b]}", 0.03)
        for sid in ("TRAP", "DRILL", "RNB", "BOOMBAP"):
            add(f"BEAT {sid} {m}", f"{MAKE} (me |)a {MOODS[a]} {MOODS[b]} {STYLES[sid]} {B}", 0.006)
    FEELS = {
        "HARD": "(knocks|slaps|hits hard|goes hard|bangs|punches you in the chest|shakes the car|rattles the trunk)", "DARK": "(sounds evil|feels like a horror movie|sounds like a nightmare|gives villain)",
        "SAD": "(makes you cry|feels like a breakup|sounds like heartbreak|feels lonely|hurts)", "CHILL": "(i can vibe to|feels like a late night drive|feels like sunday morning|i can relax to|sounds like the beach)",
        "HYPE": "(gets the club jumping|goes crazy|makes people jump|gets people moving|feels like a festival|gets me pumped)", "BOUNCY": "(bounces|makes you move|makes people dance|grooves|swings)",
    }
    for m, w in FEELS.items():
        add(f"BEAT ANY {m}", f"{MAKE} (me |)(a beat|something|some drums|a loop) (that|which) {w}\n(i need|i want|let me get|gimme) (a beat|something|some drums) that {w}", 0.22)
    for m, w in {"SAD": "(sad|love|breakup|heartbreak|emotional|slow)", "HYPE": "(party|club|workout|gym|summer|anthem type)", "CHILL": "(late night|chill|slow|smoking|driving)", "HARD": "(diss|street|battle rap|fight)"}.items():
        if m in ("SAD", "HYPE", "HARD"):
            add(f"BEAT ANY {m}", f"{MAKE} (me |)(a beat|drums|something|a loop|some drums) for (a |my |this |an |){w} (song|track|record|joint)\n(i need|i want) (a beat|drums|something) for (a |my |){w} (song|track)", 0.2)


beats()
PARTS = {"HATS": "(hats|hi hats|hi-hats|hihats|hat|hat pattern|hat rolls)", "KICK": "(kick|kicks|kick pattern|kick drum)", "SNARE": "(snare|snares|clap|claps|snare pattern)", "BASS": "(808|808s|bass|bassline|808 pattern|bass line|low end pattern)", "PERC": "(perc|percs|percussion|shaker|rim)"}
INB = "( in the beat| in the pattern| on the beat| in that beat| on that beat|)"
for p, w in PARTS.items():
    add(f"TWEAK {p} MORE", f"""
        (add|put|throw|give me|i want|i need) (some |)more {w} (in the beat|in the pattern|in there|to the beat|to the pattern|)
        (add|put|throw) (some |extra |a few |another ){w} (in the beat|in the pattern|in there|to it|to the beat|)
        make the {w} busier
        (the |){w} (should|could|needs to|need to) be busier
        more (movement|going on) (in|with) the {w}
    """, 0.28)
    add(f"TWEAK {p} LESS", f"""
        (the |those |them |)({w}) (are|is) (too busy|too much going on|doing too much|all over the place|overdone){INB}
        (fewer|not so many|less busy) {w}{INB}
        (take|pull|strip) (some|a few) (of the |of those |){w} (out|away){INB}
        (thin|calm|slow) (out |down |)the {w} (down|out|){INB}
        too many {w}{INB}
        simplify the {w}{INB}
    """, 0.28)
    add(f"TWEAK {p} NEW", f"""
        (switch|change|flip|mix|swap|redo|rewrite) (up |)the {w}{INB}
        (switch|change|flip|mix) the {w} up{INB}
        (give me|try|do|i want|i need|let me hear) (a |some |)(different|new|another|other) {w}{INB}
        (the |that |){w} (is|are) (kinda |too |so |)(boring|weak|corny|repetitive|stale|plain|not it|basic)
        i (don't like|hate|ain't feeling|'m not feeling) (the |that |those ){w}{INB}
    """, 0.3)
    add(f"TWEAK {p} DROP", f"""
        (take|leave|cut) (the |all the |){w} (out of the (beat|pattern)|out completely|out altogether)
        (remove|drop|delete|lose|kill|get rid of) (the |all the |){w} (in|from) the (beat|pattern)
        no {w} in (the|this|that) (beat|pattern)
        (same|that) beat (but |)(without|minus|with no) (the |){w}
    """, 0.25)
    add(f"TWEAK {p} LOUDER", f"(harder|louder|stronger|heavier) {w} (in the beat|in the pattern|)\nmake the {w} (hit harder|knock|knock more|punch more|slap|hit)\n(the |){w} (in the beat|in the pattern) (needs|need) (to hit harder|more punch|to be harder)", 0.2)
    add(f"TWEAK {p} SOFTER", f"(softer|lighter|gentler) {w} (in the beat|in the pattern|)\nmake the {w} (hit softer|less aggressive|lighter|more subtle)\n(the |){w} (hit|hits|are hitting) too hard", 0.2)
    add(f"TWEAK {p} BOUNCY", f"make the {w} (bounce|bounce more|swing|groove|groove more|dance|slide)\n(more bounce|more groove|more swing|bounce) (in|on|to) the {w}\nthe {w} (needs|need) more (bounce|swing|groove)", 0.2)
COMPAR = {"DARK": "(darker|more evil|more sinister|scarier|more dark|grimier)", "HARD": "(harder|heavier|more aggressive|tougher|grittier|hit harder|knock more|knock)", "CHILL": "(more chill|smoother|calmer|more laid back|more mellow|more relaxed|softer|chiller)",
          "BOUNCY": "(bouncier|bounce more|groovier|funkier|more groovy|swing more|more bouncy|bounce)", "SAD": "(sadder|more emotional|more sad|more melancholy)", "HYPE": "(more hype|more energetic|crazier|more exciting|bigger|more turnt)",
          "SIMPLE": "(simpler|more simple|less busy|more minimal|cleaner|more basic|more sparse|more stripped down)", "BUSY": "(busier|more complex|fuller|more complicated|more detailed)"}
for m, w in COMPAR.items():
    add(f"TWEAK ALL {m}", f"""
        make (it|the beat|that beat|that|this|the drums|the pattern) (a little |a bit |way |even |a lot |){w}
        (i want|i need|get) (it|the beat|the drums) {w}
        {w}
        (it|the beat|that) (should|could|needs to|has to|gotta) (be |){w}
        same (thing|beat|pattern) but {w}
        (can it be|could it be) {w}
        now (make it |){w}
    """, 0.45)
add("TWEAK ALL SIMPLE", "(the beat|it|that|this beat) (is|has) (too busy|too much going on|doing too much|too complicated|too cluttered)\n(strip|dial|break) (it|the beat|that) (down|back)\ntoo (busy|complicated|much going on)\n(less is more|keep it simple)", 0.5)
add("TWEAK ALL BUSY", "(the beat|it) (is|sounds|feels) (too simple|too basic|too plain|too empty for a beat)\n(add|put) more (going on|stuff|movement) (in|to) (it|the beat)", 0.3)
add("TWEAK ALL NEW", f"""
    (give me|try|make|do|show me|let me hear|cook up|run me) (another one|a different one|another version|a different version|something else|something different|a new one|another beat|another option|one more)
    (give me|make|try) (a different|another) (version|variation|take|flip) of (that|it|the beat|that beat)
    (switch|change|flip|mix) (it|that|the beat|the beat up|it up|that up)
    (i don't like|not feeling|i'm not feeling|i hate|ain't feeling) (it|that|that beat|that one|the beat)
    (another one|next|next one|different one|new one|something else)
    (that's|thats|it's) (not it|not the one|corny|wack|trash|boring)
    (that beat|the beat) (is|sounds) (trash|wack|boring|corny|not it|generic)
""", 1.2)

# ---- what's wrong with the sound
SND = "(sounds|sound|feels|feel|is|are|seems|gets)"
KINDA = "(kinda |really |so |too |super |a little |a bit |pretty |very |way too |hella |)"
FEEL = {
    "BURIED": ("(buried|lost|too low|too quiet|quiet|hidden|swallowed|drowned out|hard to hear|too far back|behind the beat|way in the back|underneath|covered up|too soft|not loud enough|low)",
               ["i can't hear {T}", "(can't|cannot|can barely|can hardly|barely|hardly) hear {T}( over the music| over everything| in the mix| over that|)", "{T} (gets|is getting) (lost|buried|swallowed|drowned out|covered)( in the mix| in the music| by everything|)",
                "{T} (doesn't|don't|isn't|aren't) (cut through|cutting through|sit on top|stand out|sticking out|coming through)( the mix|)", "(where is|where's) {T}( at|)", "{T} (doesn't|don't|won't) sit (right|in the mix|well|on the beat)",
                "{T} (sounds|sound|feels) like (it's|they're|its|theyre) (behind|under|underneath|in another room from) (the music|everything|the instrumental|a wall)"]),
    "TOOLOUD": ("(too loud|way too loud|overpowering|overwhelming|too much|sticking out|on top of everything|blasting|too hot|way too hot|too high|super loud)",
                ["{T} (is|are) (drowning|covering|burying|overpowering|swallowing|stepping on|fighting|eating up|taking over|killing) (me out|me|everything|my voice|my vocals|the vocals|the mix|the song|everything else|my words)", "{T} (sticks|stick|jumps|pokes) out( too much|)", "all i (can |)hear is {T}", "too much {T}( in the mix|)", "{T} (takes|take) over( the song| the mix|)"]),
    "MUDDY": ("(muddy|cloudy|muffled|boxy|murky|unclear|blurry|congested|foggy|mushy|honky|not clear|stuffy)", ["(clean|clear) up (the mud|the mix|{T})", "there's (too much |)mud (in {T}|)", "{T} (lacks|needs|need) (clarity|to be clearer|to be cleaner)", "make {T} (clearer|cleaner|more clear)", "(sounds|sound) like (there's|theres) a blanket (over it|on it|over {T})"]),
    "HARSH": ("(harsh|piercing|shrill|too bright|sharp|painful|tinny|screechy|ear piercing|abrasive|scratchy|brittle)", ["{T} (hurts|hurt|is hurting|are hurting|is killing|stabs) my ears", "(too much|there's too much) (treble|high end|highs)( on {T}| in {T}|)", "make {T} (less harsh|smoother|less sharp|less bright|warmer)"]),
    "THIN": ("(thin|weak and thin|small|tinny and small|hollow|no body|skinny|like a phone|like a tin can)", ["{T} (has|have|got) no (body|weight|warmth|low end)", "{T} (needs|need) (more |some |)(body|warmth|weight|thickness)", "make {T} (thicker|fuller|fatter|warmer and thicker|more full)", "thicken (up |){T}", "{T} (sounds|sound) like (i'm on the phone|a phone call|a cheap mic)"]),
    "BOOMY": ("(boomy|rumbly|woofy|too bassy|bassy|too subby|flubby|uncontrolled in the low end)", ["(the low end|the bass|the lows|low end) (is|are) (out of control|too much|messy|a mess|all over the place|crazy|overwhelming)", "(too much|there's too much) (low end|bass|sub|lows|rumble)( on {T}| in {T}|)", "{T} (is|are) shaking (the room|everything|my speakers)", "tighten (up |)(the low end|{T}|the bass)"]),
    "CLIP": ("(clipping|distorting|distorted|in the red|peaking|crackling|breaking up|blown out|redlining|overloading|hitting red)", ["{T} (keeps|is) (clipping|peaking|going red|hitting the red|going into the red)", "(it's|its|we're) (clipping|distorting|in the red|peaking|crackling)", "(there's|theres|i hear) (distortion|clipping|crackling|crackle)( on {T}| in {T}|)", "why (is|does) {T} (red|clipping|distorted|crackle)"]),
    "SIBILANT": ("(too sibilant|sibilant|too essy|hissing on the s|spitty)", ["(the |my |those )(s|s's|esses|s sounds|ss|s sound) (is|are|sound|sounds|hurt|hurts|stick out|jump out) (too |so |really |)(loud|sharp|harsh|much|crazy|bad|piercing|)", "(too much|a lot of) (sibilance|s sounds|ess sounds)( on {T}| in {T}|)", "(tame|fix|soften|calm) (the |my )(s sounds|esses|sibilance|s's)", "every (s|time i say s|s i say) (hurts|is loud|cuts|hisses)"]),
    "EMPTY": ("(empty|bare|incomplete|unfinished|like something is missing|naked|too open)", ["(something is|something's|somethings) missing( in the song| in the beat| in the mix|)", "(the song|the mix|it|the hook|the track) (needs|need) (something|something else|more|more going on|filling out)", "fill (out |up |)(the song|the mix|the hook|the space)", "make the (hook|chorus|song) (bigger|fuller|feel bigger|huge)"]),
    "CROWDED": ("(crowded|cluttered|messy|chaotic|too full|busy in the mix|packed|jumbled|cramped)", ["(there's|theres) (too much|a lot) going on( in the mix| in the song|)", "(everything|all of it|the instruments) (is|are) (fighting|clashing|competing|stepping on each other)", "(everything|it all) (clashes|fights|runs together|blends together too much)", "i (need|want) more space (in the mix|for {T})", "make (room|space) for {T}"]),
    "DRY": ("(dry|too dry|too close|naked and dry|dead|in your face dry)", ["{T} (needs|need) (space|some space|some room|atmosphere|depth|some ambience|air around it)", "{T} (sounds|sound|feels) like (it's|i'm) in a closet", "make {T} (feel|sound) (further back|distant|spacious|more spacious|dreamy|bigger and dreamy)", "{T} (has|have) no (space|depth|atmosphere)"]),
    "DULL": ("(dull|flat|lifeless|dark and dull|boring sounding|dead sounding|not bright enough|plain|bland|blah)", ["{T} (needs|need) (more |some |)(air|sparkle|shine|brightness|life|presence|top end|energy)", "(brighten|liven) (up |){T}( up|)", "make {T} (brighter|shine|sparkle|pop|more bright|come alive|crisp|crispier)", "{T} (has|have) no (life|energy|top end|air|shine|sparkle)"]),
    "PITCHY": ("(off key|out of tune|pitchy|flat on the notes|sharp on the notes|out of key|not in tune|off pitch)", ["i (sound|sang|was singing|am|keep going) (off key|out of tune|pitchy|out of key|flat)", "(fix|correct|tune) (my |the )(pitch|notes|tuning)", "{T} (isn't|aren't|don't sound|doesn't sound) (in tune|on key|in key)", "i (can't|didn't) hit (the|that|those) (note|notes)", "my (pitch|notes) (is|are) (off|bad|wrong)"]),
    "OFFTIME": ("(off beat|off time|late|early|out of time|not on beat|behind|rushed|dragging|out of sync|sloppy|not tight)", ["{T} (isn't|aren't|ain't|don't) (lined up|line up|tight|in time|on beat|synced|synced up|together)", "i (was|am|came in|keep coming in) (late|early|off beat|behind|too soon|too late)", "(tighten|line) up {T}", "(fix|correct) (the |my )timing( on {T}| of {T}|)", "my (timing|flow) (is|was) off"]),
    "NOISE": ("(noisy|hissy|buzzing|full of noise|humming|staticky)", ["(there's|theres|there is|i hear|i'm getting) (a |some |)(hiss|hum|buzz|static|noise|background noise|room noise|fan noise|echo from my room|buzzing)( on {T}| in {T}| in the back| behind my voice|)", "(get rid of|remove|clean up|take out) (the |that |this )(hiss|hum|buzz|noise|static|background noise|room noise)( on {T}| from {T}|)", "you can hear (my room|my fan|the ac|my computer|my dog|traffic)( in {T}| on {T}|)"]),
    "LATENCY": ("(delayed in my headphones|late in my ears|lagging|laggy|delayed when i record)", ["i hear (myself|my voice|it) (late|delayed|with a delay|twice|a second later|back late)( in my headphones| in the headphones| when i record|)", "(there's|theres|there is) (a |some |)(delay|lag|latency) (when i (rap|sing|record|speak)|in my headphones|on my mic|in my ears|monitoring)", "my (headphones|voice|monitoring|mic) (is|are) (delayed|lagging|late|behind)", "(it|everything) lags when i (record|rap|sing)", "(fix|remove|kill) (the |this )(latency|lag|delay in my headphones)"]),
    "UNEVEN": ("(uneven|inconsistent|all over the place in volume|too dynamic|up and down|jumpy)", ["(some|certain) (words|lines|parts|bars) (are|is) (louder|quieter|too loud|too quiet|lower|softer|way louder)( than others| than the rest|)", "(the |my )(volume|level|levels|loudness) (jumps|keeps changing|goes up and down|changes|is all over the place|is inconsistent|moves around|keeps jumping)( when i sing| on {T}| in {T}|)", "(even|level|smooth) out {T}", "{T} (goes|go) (in and out|up and down|from quiet to loud)", "control the (dynamics|volume)( on {T}| of {T}|)"]),
    "WEAK": ("(weak|soft|limp|not hitting|not punching|not knocking|no punch|flabby)", ["{T} (doesn't|don't|isn't|aren't|ain't) (hit|hitting|knock|knocking|slap|slapping|punch|bang)( hard enough| enough| hard|)", "{T} (needs|need) (more |some |)(punch|knock|impact|slap|bite|smack)", "make {T} (hit|hit harder|knock|slap|punch|punch through|punchier|bang)( in the mix|)", "{T} (has|have) no (punch|impact|knock)"]),
    "NARROW": ("(narrow|too narrow|mono|too mono|too centered|small and narrow|all in the middle)", ["(widen|spread|open up) {T}( out| up|)", "make {T} (wide|wider|sound wide|more stereo|bigger and wider)", "{T} (needs|need) (more |some |)(width|stereo|spread|widening)", "(everything|it all) (is|sounds) (in the middle|in the center|mono|stacked in the center)"]),
    "GENERIC": (None, ["(the mix|the song|this|it|my song|my mix|the track|everything) (sounds|sound|feels) (kinda |really |so |)(bad|off|amateur|cheap|homemade|like a demo|trash|terrible|unprofessional|weird|not right|wrong|low quality|wack)",
                       "make (it|the mix|the song|this|my song|everything) sound (professional|like a hit|major label|high end|better|good|pro|clean|industry|industry ready|like the radio|radio ready|polished|amazing|like a real song|crazy|studio quality)",
                       "(mix|fix|clean up|balance|polish|help with|help me with) (this|the song|the mix|my song|my mix|the track|it|everything)( for me| up|)", "(can you |please |)mix (this|it|my song|the song|my vocals)( for me|)",
                       "(what's|what is) wrong with (my|the|this) (mix|song|sound)", "(how does|how's) (the|my) mix (look|looking)", "(check|look at|rate|judge|review) (the|my) (mix|levels|faders)", "(balance|set) (the|my) (levels|faders|mix)( for me|)", "(why|how come) (does |)(my|the) (mix|song) (sound|sounds) (bad|off|cheap|so bad|like this)", "(what should i|what do i|what would you) (fix|change|do)( to the mix| in the mix| to this| next|)"]),
}
IT_ONLY = {"GENERIC", "LATENCY"}
for prob, (adj, more) in FEEL.items():
    k = 1.3 if prob in ("BURIED", "TOOLOUD", "GENERIC") else 0.8
    if adj:
        add(f"FEEL {prob} @T", f"""
            {THE}{{T}} {SND} {KINDA}{adj}
            {THE}{{T}} (sounds|sound) {adj} (to me|in the mix|right now|in my headphones|on my phone|in the car)
            why (does|do|is|are) {THE}{{T}} (sound |)(so |){adj}
            {THE}{{T}} (still |just |always |) {SND} {adj}
        """, k * 0.55)
        add(f"FEEL {prob}", f"""
            (it|everything|the mix|this|the whole mix|the song|the whole thing|it all|the track|the whole song) {SND} {KINDA}{adj}
            {KINDA}{adj}
            why (does|is) (it|everything|this|the mix) (sound |)(so |){adj}
        """, k * 0.3)
    withT = [m for m in more if "{T}" in m]
    for m in more:
        # A pattern with an optional "on {T}" teaches both the with- and the without-track meaning.
        opt = re.search(r"\([^()]*\{T\}[^()]*\|\)", m)
        if opt:
            bare = re.sub(r"\([^()]*\{T\}[^()]*\|\)", "", m)
            add(f"FEEL {prob}", bare, k * 0.6 / len(more))
            for alt in opt.group(0)[1:-1].split("|"):
                if "{T}" in alt:
                    add(f"FEEL {prob} @T", m.replace(opt.group(0), alt.replace("{T}", THE + "{T}")), k * 0.4 / len(more))
        elif "|{T}" in m or "{T}|" in m:
            add(f"FEEL {prob}", re.sub(r"\|?\{T\}\|?", lambda x: "|" if x.group(0).count("|") == 2 else "", m), k * 0.4 / len(more))
        elif "{T}" in m:
            add(f"FEEL {prob} @T", m.replace("{T}", THE + "{T}"), k * 1.0 / len(more))
        else:
            add(f"FEEL {prob}", m, k * (2.2 if prob in ("GENERIC", "LATENCY") else 1.0) / len(more))

# ---- questions
HOW = "(how do i|how can i|how do you|how should i|how would i|what's the best way to|best way to|what is the way to|show me how to|teach me how to|help me|tips on how to|how to|explain how to|can you show me how to)"
WHAT = "(what is|what's|what does|explain|tell me about|what do you know about|break down|what's the point of|why do people use|when should i use|do i need|should i use)"
QA = {
    "VOCALCHAIN": ["(what|which) (plugins|effects|fx|chain|plugins should i) (should i |do i |can i |)(use|put|need|go) (on|for) (my |the |)(vocals|vocal|voice|lead)", "(what's|what is) (a |the |your |)(good|best|basic|simple|go to) (vocal chain|chain for vocals|effects chain|chain)", f"{HOW} (process|mix|treat) (my |)(vocals|vocal|voice|rap vocals)", "vocal chain", f"(what order|which order) (do|should) (my |the |)(plugins|effects) go( in|)", "(set up|build|give me|make) (a |my |)vocal chain"],
    "EQ": [f"{HOW} (eq|use eq|equalize|use an eq)( my vocals| my voice| the vocal| a vocal| the beat|)", f"{WHAT} (eq|equalizer|an eq|low cut|high pass|high pass filter|a high pass)( mean| do|)", "(what|which) (frequency|frequencies|eq settings|eq moves|eq curve) (should i |do i |)(cut|boost|use|remove|go for)( on vocals| on my voice| on my vocal|)", "(where|what) (should|do) i cut( on my vocal| on vocals|)", "(add|put|throw) (some |an |)eq (on|to) (my |the )(vocal|voice|vocals)", "eq settings( for vocals| for rap| for singing|)"],
    "COMP": [f"{HOW} (compress|use a compressor|use compression on|set a compressor for)( my vocals| my voice| vocals| the vocal|)", f"{WHAT} (compression|a compressor|compressor|ratio|threshold|attack and release)( mean| do|)", "(what|which) (ratio|attack|release|threshold|compression settings|compressor settings)( should i use| is good| do i need|)( for vocals| for rap| on my voice|)", "compress(ion|or) settings( for vocals| for rap|)", "(add|put|throw) (a |some |)(compressor|compression) (on|to) (my |the )(vocal|voice|vocals)", "(how much|how hard) (compression|should i compress)( on vocals|)", "(is there|got) (a |any |)good (compression|compressor) (preset|setup|settings)"],
    "REVERB": [f"{HOW} (add|use|set up|put|get|do) (a |some |the |)reverb( on my vocals| on my voice| on vocals|)", f"{WHAT} (reverb|a reverb|decay|pre delay|a reverb send)( mean| do|)", "(add|put|throw|give me|i want) (some |a little |more |a |)(reverb|verb|hall|room sound|plate) (on|to|for) (my |the )(vocal|voice|vocals|snare|hook)", "(how much|what kind of|which|what) reverb( should i use| do i need| works|)( on vocals| for rap| on my voice| for singing|)", "reverb settings"],
    "DELAY": [f"{HOW} (add|use|set up|do|get) (a |some |the |an )(delay|echo|throw|delay throw)( on my vocals| on my voice| on vocals| effect|)", f"{WHAT} (a delay|a delay throw|slapback|a slap delay)( mean| do|)", "(add|put|throw|give me|i want) (some |a little |a |an )(delay|echo|slap delay|slapback) (on|to|for) (my |the )(vocal|voice|vocals|hook|last word)", "delay settings", "make (my|the) (last word|words) (echo|repeat)", "make the last word echo"],
    "AUTOTUNE": [f"{HOW} (use|get|add|put|turn on|install) (autotune|auto tune|auto-tune|pitch correction|the autotune sound|that autotune sound)( on my voice| on my vocals|)", f"{WHAT} (autotune|auto tune|pitch correction|retune speed|melodyne|newtone)( mean| do|)", "(add|put|throw|give me|i want|turn on) (some |the |)(autotune|auto tune|auto-tune|pitch correction)( on my voice| on the vocal| on my vocals|)", "autotune settings", "(what|which) (retune speed|key do i set autotune to|autotune settings)( should i use|)", "make me sound like (a robot|t-pain|travis scott|future)"],
    "DEESS": [f"{HOW} (de-ess|deess|use a de-esser|use a deesser|de ess)( my vocals| my voice| vocals|)", f"{WHAT} (a de-esser|de-essing|a deesser|deessing)( mean| do|)", "(add|put) a (de-esser|deesser|de esser) (on|to) (my |the )(vocal|voice)", "de-esser settings"],
    "MASTER": [f"{HOW} (master|finish|do the mastering on)( a song| my song| the song| my track| in fl| it|)", f"{WHAT} (mastering|a limiter|maximus|a master chain)( mean| do|)", "(what|which) (goes|plugins go|should i put|do i put) on (the |my )master", "(master|finish) (my song|the song|this song|this track|it for me|this)", "(give me|what's a good) (a |)(master|mastering) chain", "(what's|what is) the difference between mixing and mastering"],
    "LOUDNESS": ["how loud should (my |the |a )(song|master|track|mix|final) be", "(what|how many) (lufs|loudness|db)( should i master to| for spotify| for apple music| for streaming| should my master be|)", "(what level|how loud) (do i|should i) master (to|at|for)( apple music| streaming| youtube| tiktok|)", "why (is|does) my song (quieter|sound quieter|so quiet)( than other songs| on spotify| than everyone else|)", f"{HOW} (make my song|get my song|make it|make the master|get my master) (louder|loud|as loud as other songs)", f"{WHAT} lufs( mean|)"],
    "SIDECHAIN": [f"{HOW} (sidechain|side chain|side-chain|duck the bass|duck the 808|duck the beat)( the kick and 808| the 808 to the kick| the beat to my vocal| in fl| with my vocal|)", f"{WHAT} (sidechain|side chain|sidechaining|ducking|side chaining)( mean| do|)", f"{HOW} (get|make) (the |my |)(kick and bass|kick and 808|808 and kick|kick and the bass) (work together|sit together|to work together|stop clashing|stop fighting|not clash)", "(the |my |)(kick and 808|kick and bass|808 and kick) (clash|fight|are fighting|are clashing|don't work together)", "sidechain (the |my )(808|bass|beat)( to the kick| to my vocal|)"],
    "EXPORT": [f"{HOW} (export|bounce|render|save|download|share|send out|upload)( my song| the song| a wav| to wav| to mp3| this| it| my beat| the stems| stems| the project)", "(export|bounce|render) (it|this|the song|my song|to mp3|to wav|the stems|the beat)", "(what|which) (format|file type|sample rate|bit depth|settings) (should i |do i |)(export|use|upload|render)( in| to| with|)( for spotify|)", "(wav or mp3|mp3 or wav)", "where (do|does) (my |the |)(exports|songs|recordings|files) (go|save|end up)"],
    "DOUBLES": [f"(should|do) i (need to |)(double|record a double of|stack|do doubles on|record stacks for) (my |the |every |)(vocals|vocal|hook|verse|lines|line|everything)", f"{HOW} (record|do|mix|use|make|stack) (doubles|a double|vocal doubles|vocal stacks|layers)", f"{WHAT} (doubles|a double|doubling|stacking|vocal layers)( mean| do|)", "(where|how loud) (should|do) (my |the |)doubles (go|be|sit)", "how many (doubles|layers|stacks) (should i |do i |)(do|need|record)"],
    "ADLIBS": [f"{HOW} (record|do|make|come up with|mix|write|use) (good |my |better |some |)(ad libs|adlibs|ad-libs)", f"{WHAT} (ad libs|adlibs|an ad lib|ad-libs)( mean| do|)", "(where|when|how loud) (should|do) (my |the |i put |i do |)(ad libs|adlibs)( go| be| sit|)", "(give me|i need) (some |)(ad lib|adlib) (ideas|tips)"],
    "MICTECH": ["how (far|close|near) (should i|do i need to|do i) (be|stand|get|stay)( to| from|) (the |my |)mic(rophone|)", f"{HOW} (stand|hold the mic|use a pop filter|use the mic|position the mic|place the mic|record vocals|set up my mic|treat my room|stop popping my p's|record at home)", "(do i|should i) (need|get|use|have) (a pop filter|foam|acoustic foam|a vocal booth|a shock mount)", "(what|which) mic( should i (buy|use|get)|rophone should i (use|get)| is best| is good for rap)", "mic (technique|tips|placement|position)", "my (p's|plosives|p sounds) (pop|are popping|are loud)"],
    "GAIN": ["(what|how high|how loud) (should|do) (i set |)(my |the )(gain|input|preamp|mic level|recording level|input gain|interface)( be| to| at|)", f"{HOW} (set|gain stage|set up|check) (my |the |)(gain|levels|input|mic gain|input level|gain staging)( before i record|)", f"{WHAT} (gain staging|headroom|gain)( mean|)", "(what|how many) (db|level) should (i record at|my voice hit|my mic peak at|i be hitting)", "(is my mic|am i) (too hot|too loud going in|hitting too hard)", "(what level|what db) should i record( my vocals| at|)"],
    "LATENCY": [f"{HOW} (fix|lower|reduce|stop|remove|get rid of) (the |my |)(latency|lag|input delay|monitoring delay|recording delay)( in fl| when recording|)", f"{WHAT} (latency|buffer size|asio|buffer|asio4all|fl studio asio)( mean| do|)", "(what|which) (buffer size|audio driver|driver|buffer)( should i use| should i set| is best|)"],
    "ARRANGE": [f"{HOW} (arrange|structure|lay out|build|finish|map out|organize) (a |my |the |this )(song|track|beat|whole song)", "how (long|many bars) (should|is) (a |the |my )(hook|verse|song|intro|chorus|bridge)( be|)", "(what's|what is) (a good|the best|a normal|the usual) (song structure|structure|arrangement|layout)", "(what|which) (comes|goes|should come) (after|before) (the |)(hook|verse|bridge|intro)", "(where|when) should (the |my )(hook|verse|beat drop|bridge) (come in|go|start|be)", "song structure"],
    "TEMPO": ["(what|which|how fast) (bpm|tempo|speed)( is| are| do| should i use for| for| works for|) (trap|drill|boom bap|house|r&b|reggaeton|lofi|a love song|rap|jersey club|hip hop)( usually| beats| at|)", "(what|how fast) (tempo|bpm) should (this|my song|the beat|i) (be|use|go with|pick)", f"{HOW} (find|figure out|tap|know) (the |a |my )(bpm|tempo)( of a beat| of this beat| of a song|)", f"{WHAT} (bpm|tempo|half time|double time)( mean|)"],
    "KEYFIND": [f"{HOW} (find|know|figure out|tell|detect|get) (the |what |a )(key|scale)( of my beat| of the beat| of a song| i'm in| my song is in| the song is in| this is in|)", "(what|which) key (is|am i in|are we in|is this|is the beat|should i use|is my song)( in| in right now|)", f"{WHAT} (a key|a scale|minor|major|a minor scale)( mean|)", "(detect|find) (the |my )key"],
    "TUNE808": [f"{HOW} (tune|pitch|glide|slide|make|play|use|mix) (my |the |an |)808(s|)( to the key| in fl| right| slides| glide| louder|)", "(is|are) my 808(s|) (in tune|in key|off|out of tune)", "(the |my )808(s|) (is|sounds|sound|are) (out of tune|off key|out of key|in the wrong key)", "808 (slides|glides|tuning|settings)"],
    "MIXORDER": [f"{HOW} (mix|start mixing|begin a mix|mix down|approach a mix|learn to mix|get better at mixing)( a song| my song| in fl|)", "where (do|should) i (start|begin)( with mixing| when i mix| mixing| with the mix|)", "(what|which) (should i mix|do i mix|do you mix|comes|goes) first( in a mix| when mixing|)", "(give me|what are) (some |your |the best |)(mixing tips|mix tips|steps to mixing|mixing steps)", "(mixing|mix) (tips|order|steps|checklist)", "walk me through (a mix|mixing|mixing a song)"],
    "HEADPHONES": ["(should i|can i|is it ok to) (mix|record|master) (on|in|with) (headphones|speakers|airpods|earbuds|monitors)", "(what|which) (headphones|speakers|monitors)( should i (buy|use|get)| are best| are good|)", "(my beat|the beat) (is |)(bleeds|leaks|leaking|bleeding) (into my mic|into the mic|through my headphones)", f"{HOW} (stop|fix) (headphone bleed|mic bleed|the bleed)", "why does my song sound (different|bad) (in the car|on my phone|on speakers)"],
}
for topic, lines in QA.items():
    add(f"QA {topic}", "\n".join(lines), 1.15)

TMP = "(tempo|bpm|speed|project tempo|project bpm)"
add("TEMPO @N", f"""
    (change|set|make|put|switch|move|bump|raise|lower|adjust|turn|take|bring|get) (the |my |){TMP} (up |down |)(to|at) {{N}}( bpm|)
    (speed|slow) (it|the beat|the song|this|everything|the track|that|the project) (up|down) to {{N}}( bpm|)
    make (it|the beat|the song|this|the project) {{N}}( bpm|)
    (put|set|take|run) (it|this|the song|the beat|the project) (at|to) {{N}} bpm
    {{N}} bpm
    {TMP} {{N}}
    (the |my |)(song|beat|project|tempo) (should|needs to) be (at |){{N}} bpm
""", 1.0)
for d, w, adj, tb in (("UP", "(speed|pick)", "(faster|quicker|more uptempo)", "(raise|increase|bump up|turn up|push up|bump)"), ("DOWN", "slow", "(slower|less fast)", "(lower|reduce|decrease|drop|turn down|bring down)")):
    part = "up" if d == "UP" else "down"
    for size, tail in (("MED", ""), ("SMALL", " " + SMALL)):
        add(f"TEMPO {d} {size}", f"""
            {w} (it|the beat|the song|this|everything|the track|that|the tempo) {part}{tail}
            {w} {part} (the beat|the song|the track|the tempo|the bpm){tail}
            {tb} (the |){TMP}{tail}
        """ + (f"""
            make (it|the beat|the song|this) (go |){adj}
            (it's|its|the beat is|this is|the song is) too {'slow' if d == 'UP' else 'fast'}
            (i want|i need) (it|the beat|the song) {adj}
        """ if size == "MED" else f"make (it|the beat|the song|this) (a bit|a little|slightly|a touch) {adj}"), 0.4)
    add(f"TEMPO {d} @N", f"""
        {w} (it|the beat|the song|this|the tempo) {part} by {{N}}( bpm|)
        {tb} (the |){TMP} by {{N}}( bpm|)
        (take|bring) (the |){TMP} {part} {{N}}
    """, 0.3)

BAND = {
    "LOW": "(low end|lows|bass frequencies|low frequencies|bottom end|bottom|sub frequencies)", "MID": "(mids|midrange|mid range|middle frequencies|low mids|mid frequencies)",
    "HIGH": "(highs|high end|top end|treble|high frequencies|top|air)",
}
for band, w in BAND.items():
    for d, v in (("DOWN", "(cut|take out|roll off|lower|reduce|pull|remove|turn down|dip|scoop|filter out|duck)"), ("UP", "(boost|add|raise|turn up|bring up|bump|push|lift|give me more|more)")):
        fr = "(on|of|from|in)" if d == "DOWN" else "(on|to|in)"
        add(f"EQ @T {band} {d} MED", f"""
            {v} (some |some of |)(the |){w} {fr} {THE}{{T}}
            (eq|with eq|with the eq) {v} (the |){w} {fr} {THE}{{T}}
        """, 0.9)
        add(f"EQ @T {band} {d} MED", f"""
            {"take" if d == "DOWN" else "put"} (some |some of |)(the |){w} {"(off|out of|off of)" if d == "DOWN" else "(on|into|back in)"} {THE}{{T}}
            {"(less|not so much)" if d == "DOWN" else "(more|some more)"} {w} {"(on|in|from)" if d == "DOWN" else "(on|in)"} {THE}{{T}}
            give {THE}{{T}} {"less" if d == "DOWN" else "(more|some|some more)"} {w}
        """, 0.9)
        add(f"EQ @T {band} {d} SMALL", f"{v} (a little|a bit of|a touch of|a tad of|a hair of) (the |){w} {fr} {THE}{{T}}\n{v} (the |){w} {fr} {THE}{{T}} {SMALL}", 0.25)
        add(f"EQ @T {band} {d} @N", f"""
            {v} (the |){w} {fr} {THE}{{T}} (by |){{N}}({DB}|)
            {v} {{N}}({DB}|) (of |on |)(the |){w} {fr} {THE}{{T}}
            {v} (the |){w} (by |){{N}}{DB} {fr} {THE}{{T}}
        """, 0.3)

add("CANT PLACE", """
    (put|place|drop|add|drag|paint|lay|paste|copy|move|arrange|throw) (it|that|the pattern|that pattern|the beat|this|the patterns|the drums|the clips|the hook|them) (on|in|into|onto|to|out on|across|down on) (the playlist|the arrangement|the timeline|the song|my song|the project|bar {N})( for me| at bar {N}|)
    (arrange|lay out|build out|build|put together) (the |my )(playlist|arrangement|full song|whole beat|song|whole song) (for me|with those patterns|on the playlist|out for me)
    (loop|repeat|copy) (the|that) (pattern|beat|loop) (for {N} bars|{N} times|across the song|through the song)
    (make|turn) (it|that|the pattern) (into |)a (full song|whole song|full beat)
""", 1.2)
PLUG = "(serum|omnisphere|kontakt|nexus|massive|vital|sylenth|gross beat|harmor|sytrus|fabfilter|pro-q|pro q 3|valhalla|soundtoys|waves|ozone|autotune pro|rc-20|rc 20|halftime|cla-2a|la2a|decapitator|flex|purity|electra|a synth|a plugin|a vst|that plugin|my plugins|a new instrument|a sound|a sample|a kit|a drum kit|a new kick|a piano)"
add("CANT PLUGIN", f"""
    (load|open|add|put|pull up|launch|insert|install|bring up|start|throw|download|find me|get me) {PLUG}( for me| on my vocal| on the vocal| on the master| on this track| on a new track| in fl|)
    (use|put) {PLUG} on (it|that|my voice|the beat|the melody)
    (make|create|add|open) (a |me a |)(new |another )(track|mixer track|channel|insert|audio track|project)( for me| for doubles| for ad libs| called double|)
""", 1.2)
add("CANT HEAR", """
    (did|does|do) (that|this|it|the take|that take|the last take|my verse|my vocals|i|the hook) sound (good|ok|okay|right|better|fire|decent|bad|off)( to you|)
    (how did|how'd) (that|i|the take|that take|my hook|my verse) (sound|do|go)
    (was|is) (that|the|this|my) (last |first |)(take|one|verse|hook) (good|better|fire|clean|usable|ok|good enough|the one)
    (which|what) (take|one|version) (was|is|sounds) (best|better|the best|cleaner|the cleanest)
    (listen to|hear) (this|that|my song|the take|my verse|it|the mix)( and tell me what you think| and tell me|)
    (can|do) you (hear|listen to) (me|it|this|the song|my song|my voice)
    (what do you think|thoughts|how was that)( of that| of that take| about the song| of my song| of my voice|)
""", 1.2)
add("LYRICS", """
    (write|give|make|come up with|drop|spit|start|finish|help me write|help me with|help me finish) (me |)(a |some |my |the |another |)(hook|verse|chorus|lyrics|bars|bridge|lines|line|punchline|song|rap|freestyle|hook idea|second verse|16)( about {W}| for this| for this beat| for the song| for me| like that|)
    (write|give me|i need|spit) (a few|{N}|some|a couple) (bars|lines|lyrics|words)( about {W}| for the hook| for the verse| on {W}|)
    (what|something|a word|words) (rhymes|that rhymes|that rhyme|rhyme) with {W}
    (i'm|im|i got|i have) (stuck|writer's block|writers block|stuck on the hook|stuck on this verse|stuck on this line|out of ideas|blanking on lyrics)
    (i don't know|idk) what to (write|say|rap about|sing about|talk about)
    (what should i|give me something to) (rap|write|sing|talk) about
    (fix|change|rewrite|improve|finish) (my |this |these |the )(lyrics|line|verse lyrics|bars|words|hook lyrics)
""", 1.8)
add("GREET", "(hey|hi|hello|yo|sup|what's up|whats up|wassup|good morning|good evening|what's good|hey there|yo yo|hiya|howdy|hey man|hi there|yo what's up)( autio| engineer| bro| man| there|)\n(how are you|how you doing|how's it going|you there|you good|you ready)", 0.8)
add("THANKS", "(thanks|thank you|thx|appreciate it|good looks|good looking out|you're the best|nice|perfect|dope|that's fire|fire|love it|that's hard|great|awesome|cool|that's it|sounds good|much better|that's better|yes that's it|you killed it|sick|beautiful|good job|nice work)( man| bro| so much| thanks|)", 0.9)
add("WHO", """
    (what|which) (can|do|could|things can) you (do|help with|help me with|control|know|do for me|do in fl)
    (who|what) are you
    (what's|what is) your name
    (are you|is this) (an ai|a robot|chatgpt|claude|skydive|a person|real|a bot|human)
    (help|help me|how does this work|how do i use this|how do you work|what is this|commands|what can i say|what can i ask|what do i say)
    (who|what company) made you
    (do you|does this) (cost money|need internet|work offline|cost anything)
""", 1.1)
add("REC", """
    (start|begin|let's start|lets start|start the|hit) (recording|the recording|record|the take)( please| for me|)
    (record|record me|record this|let's record|lets record|roll|let's roll|roll it)( now| real quick| again|)
    (i'm|im) ready( to go| to record| to rap| to sing|)( now|)( let's go| hit record|)
    (let me|lemme|i want to|i wanna) (record|record now|lay it down|lay this down|spit|rap it now|go again)
    (keep|save|use|delete|trash|throw away|scrap) (that|the last|this) (take|one)
    (stop|pause) (recording|the take|the song|playing|it)
    (press|hit) (play|record|stop)
""", 1.2)
add("PLAY", """
    (play|run|start|preview|bump|spin) (that|the|this|my|the new) (beat|pattern|loop|drums|one|groove)( back| again| for me| for a sec|)
    (let me|lemme|i want to|i wanna|can i) (hear|listen to) (it|that|the beat|the new beat|that beat|the drums you made|what you made|what you got|that one)
    (play|run) (it|that)( back| again|)
""", 1.0)
add("UNDO", """
    (undo|undo it|undo that|revert|revert that|go back|roll it back|roll back|reverse that|cancel that)( please| last change| the last move| what you just did|)
    (put|set|change|bring) (it|that|everything) back( to how it was| to normal| the way it was| to where it was| like before|)
    (it was|that was|i liked it) better before
    (nevermind|never mind|nvm|scratch that|forget that|take that change back|i take it back)
    (undo|take back|reverse) (the last|that last|your last) (thing|move|change|one)
""", 1.2)
for m, a in (("MORE", "more"), ("LESS", "less")):
    x = "(keep going|again|further|even more|more|same again)" if m == "MORE" else "(less|not that much|not so much|that's too much|went too far|too far|overdid it|too strong|back it off|ease up|dial it back)"
    add(f"{m} MED", f"{x}\n(some|do) {a}\n({'do it again|do that again|again please|more of that|keep it coming' if m == 'MORE' else 'pull it back|half that|you went too far|cut that in half|not as much'})", 0.7)
    add(f"{m} SMALL", f"(a little|a bit|just a little|slightly|a touch|a tad|a hair|a little bit|tiny bit) {a}\n({'one more notch|a little further|a bit further|little more|almost there a little more' if m == 'MORE' else 'little less|back a little|back it off a little|a little too much|slightly too much'})", 0.6)
    add(f"{m} BIG", f"(a lot|much|way way|a whole lot|a ton|lots) {a}\n({'double it|double that|double that move|go crazy with it' if m == 'MORE' else 'way too much|way too far|much too much'})", 0.4)
add("FLIP", "(no |nah |nope |)(the |)(other|opposite|wrong) (way|direction|side|one)( around|)\n(no |nah |)(go |do |)(the |)(opposite|reverse|other direction)( way| of that|)\n(flip|switch|reverse) (sides|the direction|it to the other side|the side)\ni (meant|mean|said|want) the (other|opposite) (way|side|direction)", 0.7)
add("SAME @T", f"""
    (do |)(the |)same (thing |)(to|on|for|with) {THE}{{T}}( too| as well|)
    (and |now |)(do |)(that |this |it |)(to|on|for) {THE}{{T}}( too| as well| also|)
    {THE}{{T}} (too|as well|also)
    (now|and|also) (do |){THE}{{T}}( too| as well|)
    (what about|how about) {THE}{{T}}
""", 1.0)

# ---- found by trying things artists say (each is also in eval/dev.txt in other words)
ALLW = "(everything|it all|the whole thing|the whole mix|all of it|the whole song|all the tracks|the overall volume)"
for d, v, c in (("UP", "(turn|bring|push|raise)", "(up|louder)"), ("DOWN", "(turn|bring|pull|take)", "(down|quieter)")):
    add(f"VOL ALL {d} MED", f"{v} {ALLW} {c}\nmake {ALLW} {'louder' if d == 'UP' else 'quieter'}\n{ALLW} (is|sounds) too {'quiet' if d == 'UP' else 'loud'}", 0.5)
    add(f"VOL ALL {d} @N", f"{v} {ALLW} {c.split('|')[0][1:]} (by |like |){{N}}({DB}|)", 0.3)
    add(f"VOL ALL {d} SMALL", f"{v} {ALLW} {c.split('|')[0][1:]} {SMALL}", 0.2)
add("INFO TEMPO", """
    (what|what's the|whats the|what is the) (bpm|tempo)( is this| is it| is this in| is this at| are we at| are we on| am i at| is the project| is my project| of this| of the project| of my project| right now| now|)
    (what|how fast) (bpm|tempo|speed) (is|are) (this|we|the project|this beat|this song|it)( at| in| on| running at|)
    how fast (is this|are we going|is this going|is the project|is this beat)
    (tell me|check|show me) (the|my|our) (bpm|tempo|project tempo)
""", 0.9)
add("INFO LEVEL @T", f"""
    (how loud|how high|what level|where) is {THE}{{T}} (at|set|sitting|right now|sitting at|set to)
    how (loud|high|quiet) is {THE}{{T}}( set| sitting| right now||)
    (what's|what is|whats) {THE}{{T}} (at|set to|sitting at)( right now|)
    (what's|what is|whats) the (level|volume|fader) (on|of|at on) {THE}{{T}}
    is {THE}{{T}} (muted|on|off|panned)
""", 1.8)
add("INFO CHANGES", """
    (what|which things) (did|have) you (change|changed|do|done|move|moved|touch|touched)( so far| just now| to my mix| in my project| today|)
    did you (do|change|move|touch|mess with) (anything|something|it|my faders|my mix|my levels)( just now| yet|)
    (show me|list|tell me) (what you did|what you changed|your changes|the changes|everything you changed|what you just did)
    (what just happened|what changed|what was that change)
""", 1.2)
add("CANT FILE", """
    (save|back up|backup|open|close|load|rename|reopen) (my |the |this |a |)(project|session|flp|work|file|fl project|fl file|last project|old project)( for me| please| as a new version|)
    save (it|this|everything|my work|what we have|what i got)( for me| please|)
    (start|make|open) (a |)new project
""", 0.6)
add("CANT DELETE", """
    (delete|erase|wipe|clear|trash|clean out|get rid of) (everything|it all|all of it|all my tracks|all the patterns|the pattern|that pattern|that beat|the project|the playlist|the whole song|all the takes|my project|the song|the clips)( and start over|)
    (start|let's start) (over|from scratch|from zero|all over)
""", 1.0)
add("CANT PLACE", """
    (loop|repeat|duplicate|copy|extend) (the |my |that |this |)(hook|chorus|verse|intro|8 bars|4 bars|beat|section|part|drums|melody)( twice| two times| again| for {N} bars| to the end| through the song|)
    make (the |my )(hook|verse|intro|outro|beat|song) (longer|shorter|twice as long|{N} bars|{N} bars long)
    (extend|shorten|stretch|cut down|trim) (the |my )(hook|verse|intro|outro|song|beat)
    (move|slide|shift) (the |my )(hook|verse|vocals|vocal|clip|intro) to bar {N}
""", 0.9)
FXON = "( on my vocal| on my vocals| on my voice| on the vocal| on the hook| on me| on it| on the lead|)"
add("QA REVERB", f"(it's|its|my voice is|the vocal is|my vocals are) too (wet|echoey|washed out|roomy)\nthe reverb is (too much|too loud|too long|drowning me|washing me out)", 0.8)
add("QA DELAY", f"the (delay|echo) is (too much|too loud|all over the place|messy)", 0.5)
add("QA AUTOTUNE", f"(i sound|my voice sounds) (too robotic|like a robot|too tuned|too auto tuned)", 0.5)
VO = "(voice|vocal|vocals|lead vocal)"
add("QA PITCHSHIFT", f"""
    (make|get) my {VO} (deeper|lower pitched|higher pitched|deep|sound deeper|sound higher|sound like a demon|chipmunk|sound like a chipmunk|sound monstrous|pitched down|pitched up)
    (pitch|tune) (my |the |that |)({VO}|hook|verse|sample|melody) (down|up)( {{N}} semitones| an octave| a bit| some|)
    {HOW} (pitch my voice down|pitch my voice up|make my voice deeper|make my voice higher|get a deep voice|do the pitched down vocal|pitch shift)
    i want (a deep voice|a deeper voice|a demon voice|a pitched down voice)( on the hook| on this part|)
""", 0.8)
STAR = "(drake|future|travis|travis scott|kendrick|carti|playboi carti|the weeknd|weeknd|lil baby|gunna|uzi|juice wrld|sza|rihanna|beyonce|post malone|young thug|21 savage|j cole|eminem|kanye|michael jackson|bruno mars|burna boy|metro|a pro|my favorite artist|a real artist|the radio|{W}|{W} {W})"
add("QA REFERENCE", f"""
    {HOW} (get|make) (my |the |)({VO}|mix|song|voice|beat|sound|track) (to |)(sound |)like {STAR}
    {HOW} (sound|sound more|sound exactly) like {STAR}
    make (me|my voice|my vocals|my vocal|my mix|this|it|the mix|my song) sound like {STAR}
    (i want|i need) (to sound|my voice to sound|my vocals to sound|my mix to sound|the mix to sound|it to sound) like {STAR}
    (give me|i want) (that |the |a |){STAR} (vocal sound|vocal chain|voice|vocal effect|mix)
    {HOW} (use a reference|use a reference track|match a reference|compare my mix)( track| to another song|)
""", 1.0)
add("QA VOICECARE", """
    (my voice|my throat) (hurts|is tired|is gone|is hoarse|is shot|keeps cracking|cracks|is cracking|is dying|is scratchy|is raspy today)
    why (does|is) my (voice|throat) (crack|cracking|hurt|hurting|hoarse|give out|gone|so raspy)
    (how do i|how can i|how to|what should i do to) (warm up|warm up my voice|save my voice|protect my voice|stop my voice from cracking|breathe better|control my breathing|not run out of breath|get more breath)( before i record| when i rap| when i sing| for the verse|)
    i (keep running|run|am running|ran) out of (breath|air)( on this verse| in the verse| when i rap| on the hook|)
    vocal warm ups
""", 0.9)
add("QA GEAR", """
    (what|what's|whats|what is) the best (mic|microphone|interface|audio interface|headphones|monitors|mic for rap|mic for vocals|budget mic|starter mic)( under {N}| for {N}| for beginners| i can buy| to buy| right now|)
    (what|which) (mic|microphone|interface|audio interface|headphones|gear|equipment) (should i|do i need to|would you) (buy|get|use|start with)( under {N}| for {N}| for rap| for vocals|)
    (recommend|suggest) (me |)(a |some |)(mic|microphone|interface|headphones|gear|good mic)( under {N}| for vocals|)
    (is|are) (my |a |the |)(sm7b|sm58|u87|at2020|nt1|usb mic|focusrite|scarlett|cheap mic) (good|good enough|worth it|any good)( for vocals| for rap|)
""", 1.0)
add("FEEL CROWDED", """
    (put|get|make|leave|give me|i need|i want|create) (some |more |a little |)(space|room|separation|distance) between (me|my voice|my vocal|the vocal|the vocals|us) and (the |)(beat|music|instrumental|melody|drums)
    (me|my voice|my vocal|the vocal) and (the |)(beat|music|melody) (are|is) (fighting|clashing|on top of each other|stepping on each other|in the same space)
""", 0.5)
add("FEEL BURIED @T", """
    {T} (sound|sounds|feel|feels|seem|is|are) (far away|so far away|distant|too far away|like it's in another room|a mile away|way back there)
    (the 808|the beat|the melody|the guitar|the piano|the drums|the bass) (is|are|keeps|keep) (eating|eating up|masking|hiding|covering|burying|swallowing|walking over|on top of) (my |the |){T}
""", 0.7)
add("FEEL BURIED", "i (sound|feel|am|seem) (so |too |really |kinda |)(far away|distant|buried|quiet|lost|in the background|in the back|underneath everything|low)( in the mix| in this| on this|)", 0.5)
add("TEMPO UP MED", "(now |nice now |ok now |cool now |)(make|get) (it|the beat|this|the song) (faster|go faster|quicker|more uptempo)\n(faster|go faster|quicker|speed up)", 0.5)
add("TEMPO DOWN MED", "(now |nice now |ok now |cool now |)(make|get) (it|the beat|this|the song) (slower|go slower|slow down)\n(slower|go slower|slow down)", 0.5)
add("TWEAK ALL NEW", """
    (i'm|im|i am) (tired|sick|bored) of (this|that|the) (beat|pattern|loop|one)( give me something else| make another one| let's try something else|)
    (i'm over|scrap|forget) (this|that) (beat|pattern)( give me something else| make another one|)
    (this|that|the) (beat|pattern) is (getting old|played out|tired)( give me something else| switch it up|)
""", 0.5)
add("TWEAK SNARE MORE", "(add|put|throw|give me|i want|need) (a |some |another )(snare roll|snare fill|snare rolls|clap roll|drum fill|fill)( at the end| before the hook| in there| in the beat|)", 0.25)
add("TWEAK HATS MORE", "(add|put|throw|give me|i want|need) (a |some |more |)(hat roll|hat rolls|hi hat rolls|triplet hats|hat triplets|fast hats|stutter hats)( in there| in the beat| at the end|)", 0.25)
for p, w in PARTS.items():
    if p != "BASS":
        add(f"TWEAK {p} SOFTER", f"(the |those |){w} (is|are) (too loud|too much|way too loud|too harsh) in (the|that|this) (beat|pattern)\n(turn|bring) (the |){w} down in (the|that|this) (beat|pattern)", 0.2)
add("START SEC_INTRO", "(play|run|take|start|record|go) (it |this |me |)from (the top|the beginning|the very start|the start of the song|bar one)\n(back to|go to) (the top|the beginning)\nfrom the top", 0.35)
add("START @N", "(go|jump|move|skip|take me|bring me|move me|send me) (back |)to (bar|measure) {N}\n(play|run it|record) from (bar|measure) {N}", 0.4)

# ---- plugins: their knobs, on and off, what they do, and when they break
ONTR = "( on my vocal| on my vocals| on my voice| on the vocal| on the lead| on the hook| on the beat| on the master| on me| on my ad libs||||)"
OFP = "(on|of|in|for) (the |my |)"
for d, v, w, c in (("UP", "(turn|bring|push|crank|raise|bump)", "up", "(higher|up|more|longer|faster|stronger)"), ("DOWN", "(turn|bring|pull|take|lower|back)", "down", "(lower|down|less|shorter|slower|softer)")):
    one = "(raise|increase|boost)" if d == "UP" else "(lower|reduce|decrease|drop)"
    more = "(more|some more|a bit more)" if d == "UP" else "(less|not so much|not as much)"
    add(f"KNOB CTRL @C PLUG @P {d} MED", f"""
        {v} (the |my |){{C}} {w} {OFP}{{P}}
        {v} {w} (the |){{C}} {OFP}{{P}}
        {one} (the |){{C}} {OFP}{{P}}{ONTR}
        {v} (the |my |){{P}} {{C}} {w}{ONTR}
        {one} (the |my |){{P}} {{C}}{ONTR}
        (set|make|put) (the |my |){{P}} {{C}} {c}
        make the {{C}} {c} {OFP}{{P}}
        {more} {{C}} {OFP}{{P}}
    """, 0.55)
    add(f"KNOB CTRL @C {d} MED", f"""
        {v} (the |my |){{C}} {w}{ONTR}
        {v} {w} (the |my |){{C}}{ONTR}
        {one} (the |my |){{C}}{ONTR}
        make the {{C}} {c}{ONTR}
        (the |){{C}} (should be|needs to be|could be|has to be) {c}
        (set|put) the {{C}} (a notch |){c}
    """, 0.55)
    for size, sw in (("SMALL", SMALL), ("BIG", BIG)):
        add(f"KNOB CTRL @C PLUG @P {d} {size}", f"""
            {v} (the |my |){{C}} {w} {sw} {OFP}{{P}}
            {v} (the |my |){{C}} {OFP}{{P}} {w} {sw}
            {one} (the |my |){{P}} {{C}} {sw}
        """, 0.2)
        add(f"KNOB CTRL @C {d} {size}", f"{v} (the |my |){{C}} {w} {sw}\n{one} (the |my |){{C}} {sw}{ONTR}", 0.2)
        add(f"KNOB PLUG @P {d} {size}", f"{v} (the |my |){{E}} {w} {sw}{ONTR}\n{one} (the |my |){{E}} {sw}{ONTR}", 0.12)
    much = "(more|some more|add more|give me more|i want more|i need more|not enough|needs more|put more|stronger|heavier)" if d == "UP" else "(less|too much|way less|i want less|take off some|not so much|ease up on the|go easy on the|lighter)"
    add(f"KNOB PLUG @P {d} MED", f"{much} {{E}}{ONTR}\n{v} (the |my |){{E}} {w}{ONTR}\n{v} {w} (the |my |){{E}}{ONTR}\n(the |my |){{E}} (is|sounds) {'too weak|too subtle|too light' if d == 'UP' else 'too strong|too heavy'}".replace("(is|sounds) too weak|too subtle|too light", "(is|sounds) (too weak|too subtle|too light)").replace("(is|sounds) too strong|too heavy", "(is|sounds) (too strong|too heavy)"), 1.1)
    add(f"KNOB PLUG @P {d} SMALL", f"(a little|a bit|a touch|slightly|a tad) {'more' if d == 'UP' else 'less'} {{E}}{ONTR}\n{v} (the |my |){{E}} {w} {SMALL}{ONTR}", 0.5)
    add(f"KNOB PLUG @P {d} BIG", f"(a lot|way|much|a ton|so much) {'more' if d == 'UP' else 'less'} {{E}}{ONTR}\n{v} (the |my |){{E}} (way|all kinds of) {w}{ONTR}", 0.25)
UN = "( db| decibels| percent|%| ms| milliseconds| seconds| second| hz| khz| k|||)"
add("KNOB CTRL @C PLUG @P TO @N", f"""
    (set|put|turn|change|move|bring|make|get|switch) (the |my |){{C}} {OFP}{{P}} to {{N}}{UN}
    (set|put|turn|change|move|bring|make|get|switch) (the |my |){{P}} {{C}} to {{N}}{UN}{ONTR}
    (set|put|turn|change) (the |my |){{P}} to {{N}}{UN} {{C}}
    (the |my |){{P}} {{C}} (to|at|should be) {{N}}{UN}
    (i want|i need|give me) (the |my |){{P}} {{C}} at {{N}}{UN}
""", 1.0)
add("KNOB CTRL @C TO @N", f"""
    (set|put|turn|change|move|bring|make|get|switch) (the |my |){{C}} (to|at) {{N}}{UN}{ONTR}
    {{C}} (to|at) {{N}}{UN}
    (the |my |){{C}} (should be|needs to be|has to be) (at |){{N}}{UN}
    (i want|i need|give me|let's try) (the |a |){{C}} (at|of) {{N}}{UN}
""", 1.0)
for d, x in (("MAX", "(all the way up|to the max|to max|maxed out|full|wide open|as high as it goes)"), ("MIN", "(all the way down|to zero|to the minimum|to min|to nothing|as low as it goes)")):
    add(f"KNOB CTRL @C {d}", f"(turn|set|put|crank|bring) (the |my |){{C}} {x}{ONTR}\n{{C}} {x}", 0.35)
    add(f"KNOB CTRL @C PLUG @P {d}", f"(turn|set|put|crank|bring) (the |my |){{C}} {OFP}{{P}} {x}\n(turn|set|put|crank|bring) (the |my |){{P}} {{C}} {x}", 0.3)
for d, v in (("ON", "(turn on|switch on|enable|unbypass|activate|engage|bring back)"), ("OFF", "(turn off|switch off|disable|bypass|deactivate|shut off|kill|take off|remove)")):
    o = d.lower()
    add(f"POWER {d} @P", f"{v} (the |my |that |){{P}}{ONTR}\n(turn|switch|cut) (the |my |that |){{P}} {o}{ONTR}\n(i want|put) the {{P}} {o}{' again' if d == 'ON' else ''}", 0.9)
    add(f"POWER {d} @P", f"{v} (the |my |that |){{E}}{ONTR}\n(turn|switch|cut) (the |my |that |){{E}} {o}{ONTR}", 0.5)
add("POWER OFF @P", "(let me hear it|how does it sound|what does it sound like) without (the |my |){P}\n(no|without the) {E} for a (sec|second|minute)", 0.25)
add("ABOUT @P", f"""
    {HOW} (use|work|set up|dial in|get the most out of|operate|get started with) {{Q}}( on my vocal| on my voice| on vocals| in fl|)
    (what does|what's) {{Q}} (do|for|used for|good for)
    (what do|what does) (the |all the |)(knobs|controls|buttons|settings) (on|in) {{Q}} (do|mean)
    (explain|teach me|show me|walk me through|tell me about|break down) {{Q}}( to me| for me|)( like i'm new|)
    (how is|how's) (my |the |){{P}} (set|set up|dialed in)( right now|)
    (what's|what are) (my |the |){{P}} (settings|set to|at|set at)( right now|)
    (read|check|look at|show me) (my |the |){{P}} settings
    (what should i|where should i) set {{Q}}( to| at|)( for vocals| for rap| on my voice|)
    (good|best|starting) settings for {{Q}}( on vocals| for rap|)
    (i don't know|i don't get|i'm new to|idk) (how to use |){{Q}}
    (how does|what is|what's) {{Q}}( work| even do|)
""", 2.4)
add("INFO PLUGINS", """
    (what|which) (plugins|effects|vsts|fx) (are|do i have|have i got|did i put|are there) (on|loaded on|running on|loaded|on there on|in|inserted on) (my |the |)(vocal|vocals|lead|beat|mixer|master|project|song|track|there|this)( right now|)
    (what|which) (plugins|effects|vsts) (are|do i have) (loaded|open|running|on|up)( right now| in fl| in this project|)
    (list|show me|read me|name) (all |)(my |the |)(loaded |)(plugins|effects|vsts)( i'm using| in this project| on my vocal| that are loaded|)
    (what's|what is) (on|loaded on) my (vocal|voice|master|beat)( chain| insert|)
    what am i (running|using) on (my |the |)(vocal|master|voice|beat)
""", 0.9)
BRK = "(doesn't work|isn't working|won't work|won't open|won't load|is broken|keeps crashing|crashes|crashed|crashes fl|keeps freezing|freezes|won't show up|isn't showing up|doesn't show up|is missing|is messed up|stopped working|is glitching|has a blank window|is not loading|is acting up|won't start|gives me an error|isn't in my list|is not in fl)"
add("FIXPLUG @P", f"""
    (my |the |){{Q}} {BRK}( in fl| anymore| in fl studio| again| when i open it|)
    (fix|repair|troubleshoot|help me fix|sort out|figure out) (my |the |){{Q}}( plugin| vst| for me|)
    why (doesn't|won't|isn't|does|is) (my |the |){{Q}} (work|working|open|opening|load|loading|show up|showing up|crash|crashing|broken|freezing|missing|keep crashing)( in fl| anymore|)
    (what's|what is) wrong with (my |the |){{Q}}( plugin| vst|)
    (i can't|can't|cannot|i cant) (find|open|load|get|see|use|get to open) (my |the |){{Q}}( in fl| in my list| to open| to work|)
    (i installed|i just installed|i downloaded|i just bought) {{Q}} (but|and) (it's not there|fl doesn't see it|it won't show up|it doesn't work|it won't open|it's not in fl|it crashes)
    (get|make) (my |the |){{Q}} (to work|work|working|work again|show up)
    fl (can't|doesn't|won't) (find|see|load|open) (my |the |){{Q}}
""", 1.7)
add("FIXPLUG", """
    (which|what) (plugins|of my plugins|vsts) (are|is) (broken|not working|crashing|messed up|bad|missing)
    (fix|repair|check|troubleshoot) (all |)(my |the |)(broken |bad |missing |)(plugins|vsts|plugin)( for me| that don't work|)
    (my|some|some of my|half my|a few) (plugins|vsts) (don't work|won't open|won't load|aren't working|are broken|are missing|keep crashing|aren't showing up|don't show up)( in fl| anymore|)
    (do i have|are there) (any |)(broken|bad|missing) (plugins|vsts)
    (a|this|my|one) plugin {BRK}
""".replace("{BRK}", BRK), 0.9)

# ---- the screen
add("SCREEN", """
    (what's|what is|whats) (on|up on) (my |the |)screen( right now|)
    (look at|check|see|read|watch|view) (my |the |)(screen|window|fl window|fl screen)( and tell me what's wrong| and help me| for me| real quick|)
    (can|do) you see (my |the |)(screen|window|fl|fl studio|this window|what i see|what i'm looking at|what i'm doing|this popup|this error)
    (what|which) (window|plugin|screen|menu|thing) (is|am) (this|i in|i on|i looking at|open|that)( right now|)
    what am i (looking at|pointing at|hovering over|seeing)( right now| here|)
    (what does|what's) this (error|message|popup|pop up|box|warning|window|button|knob|screen) (say|mean|do|for|about)
    (i got|there's|fl gave me|i'm getting|it's showing) (a|an|this) (error|weird message|popup|warning|message)( on my screen| in fl|)
    (what's|what is) (this|that) (button|knob|window|menu|thing|error|icon|popup)( on my screen| in fl| here|)
    (help me with|explain) (this|what's on my) (screen|window|error|menu|popup)
    take a look at (this|my screen|what i'm doing|what i have open)
""", 2.2)
add("WHERE @X", f"""
    (where is|where's|wheres|where do i find|where can i find|where the hell is|i can't find|cant find|i can't see) (the |){{X}} (button|knob|menu|option|setting|window|tab|switch|slider|icon|section)( in fl| on my screen| on here| in this window|)
    (where is|where's|find|point to|point me to|show me) (the |){{X}} on (my |the |)screen
    (show me|point out|highlight|circle) where (the |){{X}} (is|button is|knob is|menu is)
    (find|point at|highlight|circle|point me to) (the |){{X}} (button|knob|menu|option|setting|tab|switch|slider)( for me|)
    which (button|knob|menu) is (the |){{X}}
""", 2.0)
add("CANT HEAR", f"""
    how (does|do|is|are) (my |the |){{Z}} (sound|sounding|coming across|sound to you|sound right now)
    (check|listen to|hear|take a listen to|give a listen to|analyze|have a listen to|tell me about the sound of) (my |the |){{Z}}( for me| real quick| and tell me what you hear| for problems|)
    how do i sound( right now| on this| to you|)
    (is|are) (my |the |){{Z}} too (harsh|muddy|loud|quiet|bright|dull|boomy|thin|dynamic|compressed|sibilant)( to you|)
    how (loud|quiet|bright|dynamic) (is|are) (my |the |)(mix|song|master|whole song|vocal recording|recording)( right now|)
    (does|do) (my |the |){{Z}} (sit|sit right|sit well|fit|cut through|clip)( in the mix| right|)( to you|)
    (what do|do) you hear( in my mix| on my vocal| wrong| right now| in my voice|)
    (is|are) (my |the |){{Z}} clipping
    (tell me|what's) what you hear( in the mix| on my vocal|)
    (what's|what is) (sticking out|jumping out|wrong with the sound|off about the sound)( in my mix| of my vocal| to you|)
    use your ears( on my vocal| on the mix| on this|)
""", 1.8)

OFF = """
(what's|what is) the (weather|temperature|forecast|time|date|score|news)( today| in {W}| tomorrow| right now|)
(who|what|where|when|why|how) (is|was|are|were|did|does) (the |a |my |)({W}|president|moon|biggest {W}|first {W}|best {W}|{W} {W})( today| in {W}| so {W}| born| called| made of|)
(what|who) is the (capital|population|president|king|size|price) of {W}
(how (old|tall|rich|far|big|much|many)) (is|are|was) (the |my |a |){W}( now| really|)
(order|buy|get|find|book|bring|cook|send) me (a |some |the |an )({W}|pizza|burger|flight|ticket|hotel|uber|coffee|car|table)( in {W}| to {W}| for tonight|)
(tell|send|text|call|email|message|ask) (my |)(mom|dad|friend|manager|girl|boss|brother|{W})( that i'm late| about {W}| i said hi|)
(tell me|give me|do you know) (a |another |some )(joke|story|fact|riddle|secret|recipe)( about {W}|)
(solve|calculate|what is|what's) {N} (plus|times|minus|divided by) {N}
(translate|spell|define|google|look up|search for) {W}( in spanish| for me| online|)
(open|close|install|update|restart|fix|clean) (my |the |)(browser|chrome|email|computer|phone|windows|car|wifi|printer|laptop|{W})( for me| please|)
(i (love|hate|like|miss|need|want|saw|ate)) (my |the |a |some |)({W}|food|dog|cat|job|girl|money|sleep|{W} {W})( today| so much| right now|)
(should i|can i|do i) (eat|buy|sell|wear|watch|visit|invest in|marry|quit) (a |the |my |)({W}|bitcoin|job|car|stocks)
(set|start) (a |an |my )(alarm|timer|reminder|meeting)( for {N}| for {N} minutes|)
(who (won|played|sang|wrote|invented)) (the |)({W}|game|super bowl|fight|election|{W} {W})( last night| yesterday|)
(play|watch|stream) (a |the |some )(movie|game|netflix show|youtube video)
(write|code|make|build) (me |)(a |an )(website|essay|app|email|resume|business plan|python script|poem about {W})
{W}
{W} {W}
{W} {W} {W}
{W} {W} {W} {W} {W}
{G}
{G} {G}
{G} {G} {G}
"""
add("UNK", OFF, 9)

GENERAL = """apple bank basket bear bicycle bread bridge brother butter cactus camera candle carpet castle chair cheese chicken church city cloud coach
computer cookie country cousin cow desert dinner doctor dog door dragon dress eagle earth egg elephant engine farm father feather field finger fish flag
flower forest fork france friend frog garden giraffe globe goat grandma grass hammer hat harbor heart hill history holiday homework horse hospital hotel
island italy jacket japan jelly jungle kitchen kite ladder lake lamp lawyer leaf lemon letter library lion london lunch machine magic market math mexico
milk minute mirror monkey mother mountain mouse movie museum nail neighbor nephew newspaper nurse oil onion orange oven owl painter pants park party pencil
penguin pepper phone picture pillow pilot planet plate pocket police potato prince pumpkin puppy purse queen rabbit rainbow rice ring river robot rocket roof
rope sailor salad sandwich school science scissors sheep shirt shoe shoulder sister snake soap soccer sock soup spain spider spoon squirrel stadium stairs
storm strawberry street sugar suitcase summer sweater table taxes taxi teacher texas ticket tiger toast tomato tooth tornado towel tower train tree truck
turtle umbrella uncle vacation valley van village volcano wagon wallet water whale wheel window winter wizard wolf yard zebra love pain money family struggle
hustle grind success loyalty heartbreak betrayal freedom faith jealousy growing up my city my mom my kids winning losing running walking sleeping happy angry
hungry tired green purple yellow quickly slowly maybe never always yesterday tomorrow because although""".split()


# ---- words that fill the plugin slots
CONTROLS = """threshold;threshold;threshold;ratio;ratio;attack;attack;release;release;retune speed;retune speed;retune speed;humanize;mix;mix;mix;wet;dry wet;dry/wet;wetness;wet level;dry level;blend;decay;decay;decay time;reverb time;
room size;size;pre delay;pre-delay;predelay;feedback;feedback;delay time;time;drive;drive;saturation amount;cutoff;cutoff;filter cutoff;filter;low cut;high cut;high pass;low pass;resonance;q;gain;makeup gain;make up gain;output;
output gain;output level;input;input gain;knee;range;depth;depth;amount;intensity;ceiling;tone;warmth;width;rate;detune;formant;throat;damping;diffusion;modulation;lookahead;hold;sustain;wobble;noise;
distortion;flutter;air;presence;body;high shelf;low shelf;band 1 gain;band 2 frequency;band 3 gain;frequency;peak reduction;flex tune;natural vibrato;vibrato;tracking;voices;glide;portamento;stereo width;density;character;
punch;sidechain;sidechain amount;crossover;dither;smoothing;grit;crush;bias;color;early reflections;stereo spread;swing;macro 1;macro 2;osc 1 level;reverb mix;chorus mix;freeze""".replace("\n", "").split(";")
FXKINDS = "compressor;compressor;comp;reverb;reverb;reverb;verb;delay;delay;echo;de-esser;deesser;limiter;limiter;gate;noise gate;saturator;chorus;doubler;autotune;autotune;auto-tune;auto tune;pitch correction;distortion;bus compressor;multiband compressor;plate reverb;stereo widener;bitcrusher;flanger;phaser;tape delay;expander".split(";")
EFFECTS = "reverb;reverb;reverb;verb;delay;delay;echo;autotune;autotune;auto-tune;auto tune;compression;compression;saturation;distortion;chorus;de-essing;pitch correction;tuning effect;limiting;reverb;hall reverb;slap delay;tape saturation;flanger;phaser".split(";")
PLUGINS = """auto-tune pro;autotune pro;auto-tune artist;autotune evo;auto-tune access;melodyne;waves tune;waves tune real time;graillon;graillon 2;pitcher;newtone;little alterboy;pro-q;pro-q 3;pro q 3;pro q 4;pro-c 2;pro c 2;pro-r;pro-r 2;pro-l 2;
pro l 2;pro-ds;pro-g;pro-mb;saturn 2;timeless 3;volcano 3;fabfilter;fabfilter pro q;cla-76;cla 76;cla-2a;cla 2a;cla vocals;cla-3a;1176;la-2a;la2a;ssl bus comp;ssl channel;ssl g master;rvox;r-vox;rcomp;renaissance compressor;l1;l2;l3;
c1;c4;c6;h-delay;h delay;h-comp;h-reverb;vocal rider;waves de-esser;rbass;s1 imager;doubler 2;ott;serum;serum 2;vital;massive;massive x;kontakt;omnisphere;nexus;nexus 4;sylenth;sylenth1;purity;electra;electrax;flex;harmor;
sytrus;gms;3x osc;fpc;directwave;gross beat;halftime;half time;portal;looperator;effectrix;valhalla;valhalla room;valhalla vintage verb;valhalla plate;valhalla delay;valhalla shimmer;valhalla supermassive;supermassive;echoboy;decapitator;
little plate;microshift;crystallizer;soundtoys;effect rack;devil-loc;radiator;primal tap;rc-20;rc 20;rc20;rc-20 retro color;cymatics origin;origin;diablo;ozone;ozone 11;ozone 10;neutron;neutron 4;nectar;nectar 4;rx;rx 10;trash 2;
izotope imager;vocalsynth;raum;replika;guitar rig;transient master;supercharger;vocal doubler;fresh air;slate digital;vmr;fg-x;fruity limiter;fruity compressor;fruity reeverb;fruity reeverb 2;reeverb 2;fruity delay 3;delay 3;fruity delay bank;
fruity parametric eq 2;parametric eq 2;eq 2;fruity love philter;love philter;maximus;soundgoodizer;fruity multiband compressor;edison;vocodex;fruity peak controller;fruity stereo shaper;fruity fast dist;fruity blood overdrive;hyper chorus;
luxeverb;vfx sequencer;distructor;convolver;fruity convolver;transient processor;spreader;black hole;blackhole;eventide;h3000;ultratap;crispytuner;voicemod;clarity vx;clarity;soothe;soothe 2;gullfoss;trackspacer;kickstart;kickstart 2;
lfo tool;camelcrusher;camel crusher;tal chorus;tal reverb;tdr nova;nova;tdr kotelnikov;voxengo span;span;youlean;youlean loudness meter;youlean meter;ssl native;sausage fattener;dada life;endless smile;shaperbox;shaperbox 3;pancake;
arcade;output portal;thermal;movement;analog lab;pigments;arturia;korg m1;triton;roland zenology;zenology;keyscape;trilian;labs;spitfire labs;bbc symphony;addictive drums;battery;battery 4;maschine;reason rack;spire;hive;hive 2;diva;
avenger;dune 3;rapid;ana 2;synthmaster;phase plant;mt power drum kit;sitala;sforzando;dexed;surge;surge xt;helm;tyrell;zebra;scaler;scaler 2;captain chords;melody sauce;nicky romero kickstart;antares;harmony engine;avox;waves;uad;
universal audio;plugin alliance;bx digital;shadow hills;townhouse;vsc-2;black box;black box hg-2;kelvin;fuse audio;softube;tube-tech;saturation knob;klanghelm;ivgi;dc1a;mjuc;t-racks;amplitube;bias fx;neural dsp;archetype""".replace("\n", "").split(";")
SPOTS = """export;render;save;tempo;bpm;metronome;record;recording filter;snap;playlist;piano roll;channel rack;mixer;browser;options;file;tools;view;help;patterns;add;settings;midi settings;audio settings;buffer;buffer length;input;output;audio input;
mixer input;insert input;send;sidechain;fader;pan;mute;solo;arm;arm record;disk;polarity;stereo separation;routing;plugin manager;manage plugins;find installed plugins;swing;graph editor;step sequencer;loop record;countdown;count in;
typing keyboard;undo;history;zoom;slip;slice;paint;draw;delete;bypass;threshold;retune speed;ratio;attack;release;mix;gain;low cut;preset;presets;key;scale;humanize;quantize;transport;stop;play;pattern mode;song mode;master pitch;cpu meter;wait for input;time stretch;stretch mode;fade in;crossfade;make unique;split by channel;consolidate;close;ok;install;sign in;activate;continue""".replace("\n", "").split(";")
HEARD = "mix;mix;mix;vocal;vocal;vocals;vocals;voice;voice;lead vocal;lead vox;song;beat;master;low end;recording;take;track;hook vocals;lead".split(";")


# ---- turning patterns into sentences ------------------------------------------

def expand(s, rng):
    """Resolve (a|b|) groups, innermost first."""
    while True:
        m = re.search(r"\(([^()]*)\)", s)
        if not m:
            return s
        s = s[:m.start()] + rng.choice(m.group(1).split("|")) + s[m.end():]


NUMWORDS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen".split()


def number(rng, lo=1, hi=64, dec=False):
    if dec and rng.random() < 0.2:
        return f"{rng.randint(0, 9)}.{rng.choice('5552578')}"
    n = rng.choice([rng.randint(lo, min(hi, 12)), rng.randint(lo, hi)]) if lo < 12 else rng.randint(lo, hi)
    return NUMWORDS[n] if n <= 16 and rng.random() < 0.2 else str(n)


def name(rng):
    r = rng.random()
    if r < 0.64:
        return rng.choice(NAMES)
    if r < 0.76:
        return f"{rng.choice(WORDS)} {rng.choice(NAMES).replace('my ', '')}"
    if r < 0.83:
        return f"{rng.choice(NAMES).replace('my ', '')} {rng.choice(['1', '2', '3', 'l', 'r', 'left', 'right', 'high', 'low', 'main', 'new'])}"
    if r < 0.89:
        return " ".join(rng.choice(WORDS) for _ in range(rng.choice([1, 2])))
    return gibberish(rng) if rng.random() < 0.3 else rng.choice(GENERAL)  # an unknown word is still a name


def gibberish(rng):
    return "".join(rng.choice("abcdefghijklmnopqrstuvwxyz") for _ in range(rng.randint(3, 7)))


def plugin_name(rng):
    """A product, now and then one nobody has heard of, since new ones come out every week."""
    r = rng.random()
    if r < 0.8:
        return rng.choice(PLUGINS)
    word = gibberish(rng)
    return word + rng.choice(["", "", " 2", " pro", " verb", " comp", " one", " x", " 3"]) if r < 0.95 else rng.choice(GENERAL) + rng.choice([" verb", " comp", " box", " pro", " tune", " synth"])


SLOTS = {
    "C": lambda r: r.choice(CONTROLS),
    "P": lambda r: r.choice(FXKINDS) if r.random() < 0.45 else plugin_name(r),
    "E": lambda r: r.choice(EFFECTS),  # said as an amount: "more reverb"
    "Q": plugin_name,  # named products only: "how do I use a compressor" is a question about compression
    "X": lambda r: r.choice(SPOTS),
    "Z": lambda r: r.choice(HEARD),
}


def fill(pattern, meaning, rng):
    """-> (text, meaning, {slot: (start, end)})"""
    s = re.sub(r" +", " ", expand(pattern, rng)).strip()
    out, spans, pos = "", {}, 0
    for m in re.finditer(r"\{(\w)\}", s):
        out += s[pos:m.start()]
        k = m.group(1)
        if k in "TU":
            v = name(rng)
            if out.endswith(("my ", "the ", "that ")):
                v = re.sub(r"^(my|the) ", "", v)
            if out.endswith(("the ", "that ")) and v in ("me", "myself"):
                out = re.sub(r"(the|that) $", "", out)
        elif k in "NM":
            v = str(rng.randint(60, 190)) if meaning == "TEMPO @N" else number(rng, 1, 24 if "VOL" in meaning or "EQ " in meaning else 40 if re.match("TEMPO (UP|DOWN)", meaning) else 100 if "PAN" in meaning else 180 if "CANT" in meaning else 8 if ("PREROLL" in meaning or (k == "M" and "FOR" in meaning)) else 96, dec="VOL" in meaning or "EQ " in meaning)
        elif k == "B":
            v = str(rng.randint(60, 180))
        elif k == "K":
            v = rng.choice(KEYS)
        elif k == "W":
            v = rng.choice(GENERAL)
        elif k in SLOTS:
            v = SLOTS[k](rng)
            if out.endswith(("the ", "my ")) and v.startswith(("the ", "my ", "a ")):
                v = v.split(" ", 1)[1]
            k = {"E": "P", "Q": "P"}.get(k, k)
        else:
            v = gibberish(rng)
        spans[k] = (len(out), len(out) + len(v))
        out += v
        pos = m.end()
    out += s[pos:]
    return out, meaning, spans


PRE = ["yo", "ok", "okay", "ok so", "hey", "can you", "could you", "please", "can you please", "man", "bro", "aye", "alright", "i think", "maybe", "um", "now", "let's", "go ahead and", "i need you to", "i want you to", "hey can you", "yo can you", "just", "first", "actually", "so", "also", "real quick", "nah", "honestly", "i feel like", "ngl"]
POST = ["please", "bro", "man", "for me", "real quick", "thanks", "now", "fam", "if you can", "right now", "though", "lol", "ok", "yo", "dawg"]
JOIN = [" and ", " and ", " and ", ", ", ", ", " then ", " and then ", ", then ", ". ", " but ", " also ", " and also ", " ", ", and "]
ACTION = ("VOL", "PAN", "MUTE", "UNMUTE", "SOLO", "UNSOLO", "STYLE", "PUNCH", "START", "PREROLL", "FEEL", "TEMPO", "EQ", "KNOB", "POWER")


def typo(w, rng):
    if len(w) < 4:
        return w
    i = rng.randrange(1, len(w) - 1)
    return rng.choice([w[:i] + w[i + 1:], w[:i] + w[i] + w[i:], w[:i] + w[i + 1] + w[i] + w[i + 2:]])


class Maker:
    def __init__(self, seed=0):
        self.rng = random.Random(seed)
        self.weights = [w for w, _, _ in S]
        self.act = [x for x in S if x[2].split()[0] in ACTION and " ; " not in x[2]]
        self.actw = [w for w, _, _ in self.act]
        self.banned = {norm(l.split("=>")[0]) for f in (HERE / "eval").glob("*.txt") for l in f.read_text().splitlines() if "=>" in l}

    def one(self):
        while True:
            ex = self._one()
            if norm(ex[0]) not in self.banned:
                return ex

    def _one(self):
        rng = self.rng
        n = rng.choices([1, 2, 3], [0.78, 0.18, 0.04])[0]
        parts = [rng.choices(S, self.weights)[0]] if n == 1 else rng.choices(self.act, self.actw, k=n)
        text, prog = "", []
        simple = parts[0][2].split()[0] not in ("UNK", "GREET", "THANKS")
        if simple and rng.random() < 0.28:
            text = rng.choice(PRE) + rng.choice([" ", " ", ", "])
        for i, (_, pat, meaning) in enumerate(parts):
            if i:
                text += rng.choice(JOIN)
                prog.append(";")
            need = {k[1] for k in meaning.split() if k[0] == "@"}
            while True:  # patterns with optional parts can come out without a slot the meaning needs
                t, meaning, spans = fill(pat, meaning, rng)
                if need <= set(spans) and set(spans) & {"T", "U"} <= need:
                    break
            base = len(text)
            text += t
            for tok in meaning.split():
                prog.append((base + spans[tok[1]][0], base + spans[tok[1]][1]) if tok[0] == "@" else tok)
        if simple and rng.random() < 0.15:
            text += " " + rng.choice(POST)
        return self.noise(text, prog)

    def noise(self, text, prog):
        """Typos, missing apostrophes and punctuation, keeping the pointers in step."""
        rng = self.rng
        drop_apos = rng.random() < 0.6
        slip = rng.random() < 0.14
        toks = list(re.finditer(r"\S+|\s+", text))
        victim = rng.choice([m.start() for m in toks if not m.group().isspace()]) if slip else -1
        out, moved = "", {}
        for m in toks:
            w = m.group()
            new = w
            if drop_apos:
                new = new.replace("'", "")
            if m.start() == victim and new.isalpha():
                new = typo(new, rng)
            for i in range(len(w)):
                moved[m.start() + i] = len(out) + min(i, len(new))
            moved[m.end()] = len(out) + len(new)
            out += new
        prog = [(moved[p[0]], moved[p[1]]) if isinstance(p, tuple) else p for p in prog]
        if rng.random() < 0.12:
            out += rng.choice([".", "?", "!", "..."])
        return out, prog


def norm(t):
    return re.sub(r"[^a-z0-9]+", " ", t.lower().replace("'", "")).strip()


def show(text, prog):
    return " ".join(f"[{text[p[0]:p[1]]}]" if isinstance(p, tuple) else p for p in prog)


def vocab():
    return sorted({t for _, _, m in S for t in m.split() if t[0] != "@"})


if __name__ == "__main__":
    mk = Maker(1)
    for _ in range(45):
        t, p = mk.one()
        print(f"{t}   =>   {show(t, p)}")
    print(len(S), "patterns,", len(vocab()), "meaning words")
