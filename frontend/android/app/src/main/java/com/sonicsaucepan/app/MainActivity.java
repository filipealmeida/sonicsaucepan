package com.sonicsaucepan.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
	@Override
	public void onCreate(Bundle savedInstanceState) {
		registerPlugin(NativeMidiPlugin.class);
		super.onCreate(savedInstanceState);
	}

	@Override
	public void onPause() {
		if (bridge != null) {
			bridge.triggerWindowJSEvent("sonic-app-background");
		}
		super.onPause();
	}
}
