# Testing build 0.3 in FL Studio

**New in 0.3: the Engineer tab (part 8).** It needs the new FL script: in Settings click **Install it for me**, then restart FL Studio.

This build covers: the Bridge plugin with your vocal chain, sandbox plugin tests, first-run DAW picker, recording presets, the overlay (button, mini bar, panel), plugin scan with statuses and the "Use" toggle, arm-to-record, One Take It, Punch-In, take labels, and the lyrics teleprompter with a booth view.

It takes about 15 minutes. Do it on Windows with FL Studio 2024, 2025 or 2026 (the three versions we support). If you have more than one installed, repeat part 4 in each.

## 1. Get the app

Pick one.

**A. Download the .exe (easiest).** Open the pull request on GitHub, click **Checks**, open the **CI** run, scroll to **Artifacts**, and download **AutioEngineer-windows**. Unzip it and run `AutioEngineer-0.5.1-win-portable.exe`. Windows SmartScreen will warn you because the app isn't code-signed yet: click **More info**, then **Run anyway**.

**B. Run from the code.** Install [Node.js 22 LTS](https://nodejs.org), then in a terminal:

```
git clone https://github.com/mrstarkitsperfect/autioengineer
cd autioengineer
cd app
npm install
npm start
```

## 2. One-time FL Studio setup

1. **Create two MIDI ports.** Install the free [loopMIDI](https://www.tobias-erichsen.de/software/loopmidi.html). In loopMIDI, type `AutioEngineer to FL` in the "New port-name" box and click **+**. Then do the same for `AutioEngineer from FL`. Leave loopMIDI running (it sits in the tray).
2. **Install the FL script.** In the AutioEngineer setup screen, click **Install it for me**. It copies `device_AutioEngineer.py` into `Image-Line\FL Studio\Settings\Hardware\AutioEngineer\` inside FL's user data folder. It checks both `Documents` and `OneDrive\Documents`. If your FL uses another folder (FL: **Options > File > User data folder**), click **Pick FL's folder** and choose that folder. FL only finds new scripts when it starts, so restart FL afterwards.
3. **Turn it on in FL Studio.** Restart FL Studio. Open **Options > MIDI settings**.
   - In the **Input** list, click `AutioEngineer to FL`. Set **Controller type** to **AutioEngineer (user)**, click **Enable**, and set **Port** to **200**.
   - In the **Output** list, click `AutioEngineer from FL` and set its **Port** to **200** too.
4. **Stop FL's record dialog from popping up.** In FL, click the record button once. In the "What would you like to record?" box, choose **Audio, into the playlist as an audio clip** and untick the box that shows the dialog every time. Turn record back off.
5. In AutioEngineer, click **Test connection**. All three checks should turn purple, and the top of the panel shows your FL version in a purple pill.

### If the script isn't answering

The connection card on the Session tab counts the messages going each way and says what to fix. To check FL's side:

1. In FL, open **Options > File** and look at **User data folder**. The script must be in `<that folder>\FL Studio\Settings\Hardware\AutioEngineer`. If the app didn't put it there, click **Pick FL's folder** and choose that folder. Then restart FL, because FL only finds new scripts when it starts.
2. In **Options > MIDI settings**, the Input `AutioEngineer to FL` must be **Enabled** with Controller type **AutioEngineer**, not "generic controller". The Output `AutioEngineer from FL` must use the same Port number. FL 2026 puts the Output `AutioEngineer to FL` on that port too, every time it starts, and answers there. Leave it: since build 0.5.1 the app listens to both cables. Close any other app that uses these two cables (such as Friday) while you test.
3. Open **View > Script output** and choose **AutioEngineer**. You should see "Script 0.4.2 loaded" and then "Heard the AutioEngineer app". If it says "Output port NOT assigned", fix the Output port number from step 2.

## 3. First run and overlay

| Step | Expected |
|---|---|
| Open the app for the first time | "Let's set up your studio." |
| Click **Get started** | Logo grid. FL Studio is pre-selected with an "Installed" tag |
| Click Ableton (or any other) too, then **Continue** | You can pick several. FL becomes the active DAW |
| Watch the bottom of the connect screen | "Plugin scan running in the background…", then "Plugin scan done: N plugins found" |
| Click **Done** | Setup closes into the side panel |
| Click the circle icon (top right) | Collapses to a small round button. Drag it anywhere; click it to reopen |
| Right-click the round button | Mini bar with status, style, take count, Go |
| Press **Ctrl+Alt+A** | Panel opens and closes from anywhere, even with FL in front |
| Settings (gear) > **Change DAW** | Back to the logo grid. Your choice is kept |

## 4. Recording in FL Studio

Open a beat (or any project). In FL's mixer, pick an insert, set its input to your mic, and click the insert's record arm button.

| Step | Expected |
|---|---|
| No insert armed | Panel says "Arm a track to start". Go is greyed out |
| Arm an insert | Within a second: "Ready when you are" with the insert's name. The round button glows purple |
| Disarm it | Goes back to "Arm a track to start" |
| **One Take It**: set "Start at bar" to 1, press **Go** | FL switches to song mode, jumps to bar 1, turns record on and plays. A marker "AE T1" appears in the playlist. The round button pulses red |
| Sing, then press Stop in FL (or **Stop** in the panel, or **Ctrl+Alt+S**) | FL stops and record turns off. Panel says "How was that?". It does **not** start again by itself |
| Click **Redo** | Take 1 is flagged Redo in the Takes tab, the audio stays in FL. Back to "Ready when you are" |
| **Punch-In**: set bars 9 to 11, pre-roll 1, press **Go** | FL jumps to bar 8 and plays (pre-roll, not recording), switches record on at bar 9, and stops at bar 11 |
| Check the playlist | A new audio clip that starts at bar 9 and ends near bar 11 |
| Press **Ctrl+Alt+G** in review | Keeps the take and goes again |
| Settings > Auto-continue = 5 | After a take, it counts down 5 seconds and goes again. Any button cancels it |
| **Presets**: pick "Quick punches" in the Preset box | Switches to Punch-In with 1 bar pre-roll and a 3-second auto-continue |
| Change something (e.g. pre-roll to 2) | The preset shows "(edited)" |
| Click **Save**, type a name, press Enter | Your preset is in the list and is still there after restarting the app. **Delete** removes it |

**If the punch clip starts at bar 8 instead of 9, or nothing is recorded at bar 9:** go to Settings > Punch method and choose **Record the pre-roll too**, then try again. Tell me which one worked; it tells me how your FL version handles switching record on mid-playback.

## 5. Lyrics and booth view

| Step | Expected |
|---|---|
| Lyrics tab: paste a few lines, add `@9` before a line, `(adlib)` or `[double]` after one, Save | Lines show with bar boxes and ad-lib/double tags |
| Click a line | Switches to Punch-In with that line's bars |
| Punch it, then **Keep** | The next line is selected, but nothing starts until you press Go |
| **Sync bars**: play the beat in FL and tap as each line starts | Each line gets the bar it started on |
| **Booth view** | A big black lyrics window. On a second monitor it opens full screen. Current line is big and white; the light goes red while recording |

## 6. Plugins

| Step | Expected |
|---|---|
| Plugins tab > **Rescan** | Your VST3, VST2, CLAP and AAX plugins plus FL's stock plugins, each with a status and a reason |
| Click the status filters | List narrows |
| Turn off "Use" on a plugin | It greys out and stays off after restarting the app. FL itself is unchanged |

"Works fully" and "Crashed in test" only appear after **Test plugins** (part 7).

## 7. Bridge plugin and vocal chain (build 0.2)

The Bridge is a plugin you put on your vocal insert in FL. AutioEngineer loads your own plugins into it, so you hear the chain while you record.

| Step | Expected |
|---|---|
| Plugins tab > **Test plugins** | A progress bar while each VST3 is loaded in its own sandbox. It can take a few minutes the first time. Afterwards plugins show **Works fully** or **Crashed in test**, with a reason. VST2, CLAP and FL stock plugins stay "Works (basic)" |
| If a plugin pops up a license or sign-in window during the test | It is marked "Froze…". Open it once in FL, then click Test plugins again |
| Mix tab > **Install the Bridge** | Windows asks for admin rights (click Yes). It says it went to `C:\Program Files\Common Files\VST3` |
| If you click No on the admin prompt | It goes to `...\AppData\Local\Programs\Common\VST3` instead, which FL does not load VST3 plugins from. Click Reinstall and allow it |
| FL: Options > Manage plugins > **Find plugins** | "AutioEngineer Bridge" is listed with status "ok" and the scan finishes (it must not hang on the Bridge) |
| Name your vocal insert "Vocal", put AutioEngineer Bridge in one of its slots | The Bridge window says "Connected to the AutioEngineer app" with the insert name. The Mix tab shows "Vocal chain" with a purple pill |
| Mix tab > Add a plugin (e.g. an EQ) > **Add** | It appears in the chain in the app and in the Bridge window in FL. You hear it on the vocal |
| **Open** | The plugin's own window opens on top of FL |
| **On/Off**, the arrows, **✕** | Bypass, reorder and remove work, and FL keeps playing |
| Save the FL project, close and reopen it | The chain comes back inside the Bridge |
| Record a take with the chain on | Tell me whether the recorded clip is **dry** (no effects) or **wet** (with the chain). |

## 8. Engineer tab (build 0.4)

Install the FL script again from Settings and restart FL Studio first. This build needs script 0.4.2. In FL 2026 a fader or EQ lands a moment after you ask, and the answer waits for it.

Use a copy of a project for this part. Name a few mixer inserts first, such as "Lead Vox", "Double" and "Beat". Keep FL's mixer visible so you can watch it move.

| Step | Expected |
|---|---|
| Engineer tab: type `vocal up 2 dB` | The "Lead Vox" fader moves. The reply shows the old and new dB, and FL's own reading matches |
| `mute the beat and pan the double 30 left` | Both happen in FL |
| Open **What I changed**, click **Undo** on a line | That move goes back exactly |
| `punch me in at bar 9 for 2 bars and go`, with an insert armed | Punch-In is set to bars 9-11 and it rolls. Without an armed insert, it won't record |
| Tag a `[Hook]` in Lyrics with a bar on its first line, then type `run it back from the hook` | One take starts at the hook |
| Put a kick, clap, hat and 808 in the Channel Rack, then `make a trap beat in F minor` | Two new patterns, "AE Trap Hook" and "AE Trap Verse", with steps filled in. Your own patterns are unchanged |
| Click **Play the pattern** | FL plays it. Check that the 808 changes notes and that its pitch sounds right |
| `undo` | The steps are gone and the pattern names are back |
| `turn the beat way down` | The beat drops 4 dB right away |
| `my vocal feels buried` | A short answer with a numbered plan. Nothing moves until you click **Do it** or type `yes` |
| `a little more`, then `do the same to the double` | It carries on from the last move |
| `check my mix` | It looks at your faders and suggests a list of moves |
| `my vocal sounds muddy` | It offers an EQ cut on the insert. Click **Do it**: the insert's own EQ moves in FL's mixer, and `undo` puts it back |
| `make a dark drill beat in C# minor`, then `the hats are too busy` | Three new patterns, then a new version (v2) with fewer hats |
| `set the tempo to 92`, then `undo` | FL's tempo changes and goes back. Use a project without tempo automation |
| Close AutioEngineer while FL is playing, then open it again | Nothing freezes, and it connects by itself within a few seconds |
| Turn your internet off and ask it anything | It still answers |


FL has no way for a script to place patterns on the playlist, so paint them in yourself.

## 9. Talking to Autio (build 0.5)

Put the Bridge on your vocal insert. It has to be Bridge 0.3.0; if the Mix tab says FL is running an older one, close FL, click **Reinstall** there, and open FL again. Wear headphones: through speakers, the mic hears the beat too.

| Do | You should see |
|---|---|
| Engineer tab > **Talk to Autio** | "Listening is on". The first time takes a second or two |
| With FL stopped, talk into your recording mic. Then open **Settings > Talking to Autio** | "Hearing you through FL Studio". If it says "Windows microphone", FL isn't sending the mic to the insert: pick your mic as the insert's input |
| Say "Autio, turn my vocal up two decibels" | Your words in the chat, and the fader moves |
| Right after it answers, say "a little more" with no name | It moves again |
| Say something to a friend | "Not for me", and nothing happens |
| Play the beat and rap, then sing | "Rapping", then "Singing", and nothing happens |
| While a take records, say "Autio, stop" | The take stops |
| Settings > **Talk**, **Rap**, **Sing** (12 seconds each) | "Got it." It should now mix the three up less |

If it gets something wrong, note what you said and what it wrote. That is what the next round of training needs.

## 10. Letting Autio hear the song (build 0.5)

Put the AutioEngineer Bridge on your vocal insert, and a second one on the **Master**.

| Do | You should see |
|---|---|
| Play the hook and type `listen to my vocal` | "Listening. Let it play.", then about 8 seconds later how loud it is and what stands out, with fixes to approve |
| Play the hook and type `listen to the mix` | The same for the whole song, with how far the vocal sits under it |
| Type `take some highs off my vocal`, then `undo` | You hear the top come down, then come back. The Bridge does it, so FL's own EQ doesn't move |
| Stop FL and type `listen to the mix` | It asks you to press play |

It only speaks up about clear problems, so "nothing stands out" on a rough mix is worth telling me about, with what you hear yourself.

## 11. Plugins, and seeing the screen (build 0.5)

Install the FL script again from Settings and restart FL (script 0.4.2). Load a compressor, a reverb and your pitch correction on the vocal insert.

| Do | You should see |
|---|---|
| `what plugins are on my vocal` | The ones you loaded, by name |
| `set the retune speed to 20` | The knob moves in the plugin's own window, and the answer shows the old and new number |
| `set Pro-C's output to zero`, with your compressor's name in place of Pro-C | It goes to 0 dB, not all the way down |
| `a little less reverb`, then `undo` | The mix knob goes down, then back |
| `turn off the compressor` | In FL, that slot's mix knob goes to zero. `turn the compressor back on` brings it back |
| `how do i use` and a plugin's name | What it does, how it's set now, and where to start |
| `fix` and the name of a plugin that gives you trouble | What's wrong and, when there is something to do, a plan to approve |
| Leave a plugin's window or an error open and type `what's on my screen` | What it is and what to do about it |
| `where is the metronome button` or any word you can see in FL | Where it is, with a purple ring around it for 5 seconds |

Some plugins share no knobs, or share them without numbers. Autio says so. Write down which ones.

## 12. Writing lyrics (build 0.5)

The first time, Autio asks to download the lyric writer: 2.5 GB, once, free. You can keep working while it comes in.

| Do | You should see |
|---|---|
| `what rhymes with money` | Rhymes right away, no download needed |
| `write me a hook about missing my mom` | Lines appear one at a time, in pairs that rhyme. It can take a minute |
| `another one` | A different draft of the same thing |
| Press **Do it** | The lines go on your lyric sheet under `[Hook]`. `undo` takes them out |
| `write a second verse` | It keeps to the story that's already on your sheet |
| `i'm stuck, what should i rap about` | Three questions about your own life |
| Ask for lyrics while you're recording | It says no until the take is over |

Write down how long a hook took and whether FL crackled while it was writing.

## 13. What to send back

- Your FL Studio version (it's in the purple pill at the top of the panel).
- Which steps didn't match "Expected", and what you saw instead. A screenshot helps.
- Which punch method worked (part 4).
- Plugin counts per status, and any plugin whose status looks wrong.
- Plugin test counts (Works fully / Crashed in test) and any plugin whose result looks wrong.
- Whether the take with the Bridge chain came out dry or wet.
- Engineer tab: any sentence it got wrong or didn't understand (copy it exactly), and whether faders and patterns landed right.
- Anything that felt slow, confusing or in the way while recording.

## No FL Studio handy?

Settings > **Simulator** turns on a pretend FL Studio. The Session tab gets buttons to arm a track and to "hit stop in FL", so you can try the whole flow.
