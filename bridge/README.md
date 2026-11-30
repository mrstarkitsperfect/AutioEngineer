# AutioEngineer native parts

- **AETestLoader**: loads one plugin in its own process, runs audio through it and prints a JSON report. The app runs one per plugin ("Test plugins"), so a plugin that crashes only takes down its own test process. That's where "Works fully" and "Crashed in test" come from.
- **AutioEngineer Bridge** (VST3): goes on a mixer insert in the DAW (the vocal track) and hosts a chain of VST3 plugins. It connects to the app on `127.0.0.1:47810` and takes orders as line-delimited JSON: `add`, `remove`, `move`, `bypass`, `setParam`, `params`, `show`, `chain`. The chain is saved in the DAW project.

The Bridge hosts VST3 (and AU on macOS). VST2, CLAP and FL Studio's stock plugins keep working inside FL, but the Bridge can't host them.

## Build

```
cmake -S bridge -B bridge/build -DAE_TEST_PLUGINS=ON
cmake --build bridge/build --config Release --target AETestLoader AEBridge_VST3
```

CI builds this on Windows and bundles it into the app under `resources/native`. To run the native tests locally: `AE_NATIVE_BUILD=bridge/build node --test app/test/bridgelink.test.mjs`.

## Licence note

Built on JUCE 9, which is dual-licensed: AGPLv3, or the commercial JUCE licence (it has a free tier under a revenue limit). Selling AutioEngineer closed-source needs the right JUCE licence. That is a business decision for before launch; see https://juce.com/get-juce/.
