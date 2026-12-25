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
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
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

    /** Android's own file window, where Google Drive and other cloud apps appear as places. */
    @PluginMethod
    public void saveFile(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/octet-stream")
            .putExtra(Intent.EXTRA_TITLE, call.getString("name", "Leftmark.leftmark"));
        startActivityForResult(call, intent, "placeChosen");
    }

    @ActivityCallback
    private void placeChosen(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject answer = new JSObject();
        Uri place = result.getData() == null ? null : result.getData().getData();
        if (place == null) {
            answer.put("saved", false);
            call.resolve(answer);
            return;
        }
        try (OutputStream out = getContext().getContentResolver().openOutputStream(place, "wt")) {
            out.write(call.getString("text", "").getBytes(StandardCharsets.UTF_8));
            answer.put("saved", true);
            call.resolve(answer);
        } catch (Exception e) {
            call.reject("Could not write the file");
        }
    }

    @PluginMethod
    public void openFile(PluginCall call) {
        startActivityForResult(call, new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), "fileChosen");
    }

    @ActivityCallback
    private void fileChosen(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject answer = new JSObject();
        Uri file = result.getData() == null ? null : result.getData().getData();
        if (file == null) {
            answer.put("text", "");
            call.resolve(answer);
            return;
        }
        try (InputStream in = getContext().getContentResolver().openInputStream(file)) {
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            byte[] part = new byte[16384];
            for (int n; (n = in.read(part)) > 0 && all.size() < 60_000_000; ) all.write(part, 0, n);
            answer.put("text", new String(all.toByteArray(), StandardCharsets.UTF_8));
            call.resolve(answer);
        } catch (Exception e) {
            call.reject("Could not read the file");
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
