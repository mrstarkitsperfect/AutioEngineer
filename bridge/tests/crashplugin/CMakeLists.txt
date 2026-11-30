# Test-only plugins for the test loader: one that works, one that crashes when prepared.
foreach(kind Good Crash)
  juce_add_plugin(AETest${kind}
    PRODUCT_NAME "AE Test ${kind}"
    COMPANY_NAME "AutioEngineer Tests"
    PLUGIN_MANUFACTURER_CODE Autt
    PLUGIN_CODE T${kind}
    FORMATS VST3
    COPY_PLUGIN_AFTER_BUILD FALSE)
  target_sources(AETest${kind} PRIVATE TestPlugin.cpp)
  string(TOUPPER ${kind} upper)
  target_compile_definitions(AETest${kind} PUBLIC AE_TEST_${upper}=1 JUCE_VST3_CAN_REPLACE_VST2=0 JUCE_WEB_BROWSER=0 JUCE_USE_CURL=0 JUCE_DISPLAY_SPLASH_SCREEN=0)
  target_link_libraries(AETest${kind} PRIVATE juce::juce_audio_utils juce::juce_recommended_config_flags)
endforeach()
