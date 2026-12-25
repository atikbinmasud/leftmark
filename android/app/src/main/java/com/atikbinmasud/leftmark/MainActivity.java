package com.atikbinmasud.leftmark;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SharedPlugin.class);
        // A share is taken once, not again when the screen is rebuilt.
        if (savedInstanceState == null) keep(getIntent());
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (keep(intent)) SharedPlugin.announce();
    }

    private boolean keep(Intent intent) {
        boolean fromHistory = intent != null && (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        if (intent == null || fromHistory || !Intent.ACTION_SEND.equals(intent.getAction())) return false;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (text == null) return false;
        SharedPlugin.add(text, intent.getStringExtra(Intent.EXTRA_SUBJECT));
        return true;
    }
}
