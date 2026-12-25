package com.atikbinmasud.leftmark;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.zxing.integration.android.IntentIntegrator;
import com.google.zxing.integration.android.IntentResult;
import java.util.ArrayList;
import java.util.List;

/** Hands shared links to the app, opens links in the browser and reads the code on the computer. */
@CapacitorPlugin(name = "Shared")
public class SharedPlugin extends Plugin {
    private static final List<JSObject> waiting = new ArrayList<>();
    private static SharedPlugin current;

    static synchronized void add(String text, String subject) {
        JSObject item = new JSObject();
        item.put("text", text.length() > 6000 ? text.substring(0, 6000) : text);
        item.put("subject", subject == null ? "" : subject);
        waiting.add(item);
    }

    static void announce() {
        if (current != null) current.notifyListeners("shared", new JSObject());
    }

    @Override
    public void load() {
        current = this;
    }

    @PluginMethod
    public void take(PluginCall call) {
        JSArray items = new JSArray();
        synchronized (SharedPlugin.class) {
            for (JSObject item : waiting) items.put(item);
            waiting.clear();
        }
        JSObject result = new JSObject();
        result.put("items", items);
        call.resolve(result);
    }

    @PluginMethod
    public void device(PluginCall call) {
        String name = Settings.Global.getString(getContext().getContentResolver(), Settings.Global.DEVICE_NAME);
        JSObject result = new JSObject();
        result.put("name", name == null || name.isEmpty() ? Build.MODEL : name);
        call.resolve(result);
    }

    @PluginMethod
    public void open(PluginCall call) {
        Uri uri = Uri.parse(call.getString("url", ""));
        if (!"https".equalsIgnoreCase(uri.getScheme()) && !"http".equalsIgnoreCase(uri.getScheme())) {
            call.reject("Not a web address");
            return;
        }
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            call.resolve();
        } catch (Exception e) {
            call.reject("No browser");
        }
    }

    @PluginMethod
    public void scan(PluginCall call) {
        Intent intent = new IntentIntegrator(getActivity())
            .setDesiredBarcodeFormats(IntentIntegrator.QR_CODE)
            .setPrompt("Point at the code on your computer")
            .setBeepEnabled(false)
            .setOrientationLocked(false)
            .createScanIntent();
        startActivityForResult(call, intent, "scanned");
    }

    @ActivityCallback
    private void scanned(PluginCall call, ActivityResult result) {
        if (call == null) return;
        IntentResult scan = IntentIntegrator.parseActivityResult(result.getResultCode(), result.getData());
        JSObject answer = new JSObject();
        answer.put("text", scan == null || scan.getContents() == null ? "" : scan.getContents());
        call.resolve(answer);
    }
}
