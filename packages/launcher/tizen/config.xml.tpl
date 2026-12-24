<?xml version="1.0" encoding="UTF-8"?>
<!-- Filled by tv-kit's tizen.mjs package from .env.tizen. Add a privilege only with the feature that uses it. -->
<widget xmlns="http://www.w3.org/ns/widgets" xmlns:tizen="http://tizen.org/ns/widgets" id="http://secretary-tv.local/launcher" version="{{VERSION}}" viewmodes="maximized">
  <name>Secretary</name>
  <icon src="icon.png"/>
  <content src="index.html"/>
  <feature name="http://tizen.org/feature/screen.size.all"/>
  <tizen:application id="{{PACKAGE_ID}}.Launcher" package="{{PACKAGE_ID}}" required_version="8.0"/>
  <!-- Home pressed in an app opened from here (src/home-return.ts): the page keeps running behind that app, and coming
       back to it does not load it again. -->
  <tizen:app-control>
    <tizen:src name="index.html" reload="disable"/>
    <tizen:operation name="http://tizen.org/appcontrol/operation/default"/>
  </tizen:app-control>
  <tizen:profile name="tv-samsung"/>
  <tizen:setting screen-orientation="landscape" context-menu="disable" background-support="enable" encryption="disable" install-location="auto" hwkey-event="enable"/>
  <tizen:privilege name="http://tizen.org/privilege/internet"/>
  <tizen:privilege name="http://tizen.org/privilege/application.launch"/>
  <tizen:privilege name="http://tizen.org/privilege/application.info"/>
  <tizen:privilege name="http://tizen.org/privilege/tv.inputdevice"/>
  <!-- The shelf's HDMI inputs (src/tv-inputs.ts). -->
  <tizen:privilege name="http://tizen.org/privilege/tv.window"/>
  <!-- Ask Nest records from a USB microphone (getUserMedia); see docs/launcher.md, "Room microphone". -->
  <tizen:privilege name="http://tizen.org/privilege/mediacapture"/>
  <tizen:privilege name="http://developer.samsung.com/privilege/productinfo"/>
  <access origin="*" subdomains="true"/>
</widget>
