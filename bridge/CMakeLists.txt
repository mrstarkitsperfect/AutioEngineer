# AutioEngineer native parts:
#   AETestLoader          - loads one plugin in its own process and reports what happened
#   AutioEngineer Bridge  - VST3 effect that hosts a plugin chain on a DAW insert and
#                           takes orders from the AutioEngineer app over localhost
cmake_minimum_required(VERSION 3.22)
project(AutioEngineerNative VERSION 0.2.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")

option(AE_TEST_PLUGINS "Also build plugins used only by the tests" OFF)
set(AE_JUCE_DIR "" CACHE PATH "Use a local JUCE checkout instead of downloading it")

if(AE_JUCE_DIR)
  add_subdirectory(${AE_JUCE_DIR} juce EXCLUDE_FROM_ALL)
else()
  include(FetchContent)
  FetchContent_Declare(juce
    GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
    GIT_TAG 9.0.5
    GIT_SHALLOW TRUE)
  FetchContent_MakeAvailable(juce)
endif()

set(AE_HOST_DEFS
  JUCE_PLUGINHOST_VST3=1
  JUCE_PLUGINHOST_AU=1
  JUCE_PLUGINHOST_LADSPA=0
  JUCE_PLUGINHOST_LV2=0
  JUCE_WEB_BROWSER=0
  JUCE_USE_CURL=0
  JUCE_JACK=0
  JUCE_DISPLAY_SPLASH_SCREEN=0)

# ---- test loader -------------------------------------------------------------
juce_add_console_app(AETestLoader PRODUCT_NAME "AETestLoader")
target_sources(AETestLoader PRIVATE src/testloader/Main.cpp)
target_include_directories(AETestLoader PRIVATE src)
target_compile_definitions(AETestLoader PRIVATE ${AE_HOST_DEFS} JUCE_MODAL_LOOPS_PERMITTED=1 AE_VERSION="${PROJECT_VERSION}")
target_link_libraries(AETestLoader PRIVATE
  juce::juce_audio_processors juce::juce_audio_utils
  juce::juce_recommended_config_flags juce::juce_recommended_warning_flags)

# ---- bridge plugin -------------------------------------------------------------
juce_add_plugin(AEBridge
  PRODUCT_NAME "AutioEngineer Bridge"
  COMPANY_NAME "AutioEngineer"
  BUNDLE_ID "com.autioengineer.bridge"
  PLUGIN_MANUFACTURER_CODE Autn
  PLUGIN_CODE AeBr
  FORMATS VST3
  IS_SYNTH FALSE
  NEEDS_MIDI_INPUT FALSE
  NEEDS_MIDI_OUTPUT FALSE
  EDITOR_WANTS_KEYBOARD_FOCUS FALSE
  VST3_CATEGORIES Fx Tools
  COPY_PLUGIN_AFTER_BUILD FALSE)
target_sources(AEBridge PRIVATE
  src/plugin/BridgeProcessor.cpp
  src/plugin/BridgeEditor.cpp
  src/plugin/AppLink.cpp)
target_include_directories(AEBridge PRIVATE src)
target_compile_definitions(AEBridge PUBLIC ${AE_HOST_DEFS} JUCE_VST3_CAN_REPLACE_VST2=0 AE_VERSION="${PROJECT_VERSION}")
target_link_libraries(AEBridge PRIVATE
  juce::juce_audio_processors juce::juce_audio_utils
  juce::juce_recommended_config_flags juce::juce_recommended_warning_flags)

if(AE_TEST_PLUGINS)
  add_subdirectory(tests/crashplugin)
endif()
