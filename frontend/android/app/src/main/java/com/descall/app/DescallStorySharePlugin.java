package com.descall.app;

import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Story share out of the app ("Seri ve rozet hikâyesi", src/lib/storyShareOut.js, name
 * DescallStoryShare). Android's WebView has no Web Share API, so the page hands the finished
 * story files (MP4 / WebM video, PNG) over as base64; they are written to cache/story-share and
 * offered through the system chooser (Instagram, TikTok, Photos, ...) via the app FileProvider.
 * Only the files the page made; old ones are removed on every share.
 */
@CapacitorPlugin(name = "DescallStoryShare")
public class DescallStorySharePlugin extends Plugin {
  private static final long MAX_BYTES = 40L * 1024 * 1024;
  private final ExecutorService io = Executors.newSingleThreadExecutor();

  @PluginMethod
  public void share(PluginCall call) {
    JSArray files = call.getArray("files");
    String title = call.getString("title", "");
    if (files == null || files.length() == 0) {
      call.reject("no_files");
      return;
    }
    io.execute(() -> {
      try {
        File dir = new File(getContext().getCacheDir(), "story-share");
        if (dir.exists()) {
          File[] old = dir.listFiles();
          if (old != null) for (File f : old) f.delete();
        } else if (!dir.mkdirs()) {
          call.reject("no_dir");
          return;
        }
        ArrayList<Uri> uris = new ArrayList<>();
        ArrayList<String> types = new ArrayList<>();
        long total = 0;
        for (int i = 0; i < files.length() && i < 4; i++) {
          JSONObject f = files.getJSONObject(i);
          String name = f.optString("name", "descall-story").replaceAll("[^A-Za-z0-9._-]", "_");
          String mime = f.optString("mime", "application/octet-stream");
          if (!mime.startsWith("video/") && !mime.startsWith("image/")) continue;
          byte[] data = Base64.decode(f.optString("data", ""), Base64.DEFAULT);
          total += data.length;
          if (data.length == 0 || total > MAX_BYTES) continue;
          File out = new File(dir, name);
          try (FileOutputStream os = new FileOutputStream(out)) {
            os.write(data);
          }
          uris.add(FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", out));
          types.add(mime);
        }
        if (uris.isEmpty()) {
          call.reject("no_files");
          return;
        }
        Intent send;
        if (uris.size() == 1) {
          send = new Intent(Intent.ACTION_SEND);
          send.setType(types.get(0));
          send.putExtra(Intent.EXTRA_STREAM, uris.get(0));
        } else {
          send = new Intent(Intent.ACTION_SEND_MULTIPLE);
          boolean allVideo = true;
          boolean allImage = true;
          for (String t : types) {
            allVideo &= t.startsWith("video/");
            allImage &= t.startsWith("image/");
          }
          send.setType(allVideo ? "video/*" : allImage ? "image/*" : "*/*");
          send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
        }
        ClipData clip = ClipData.newRawUri("", uris.get(0));
        for (int i = 1; i < uris.size(); i++) clip.addItem(new ClipData.Item(uris.get(i)));
        send.setClipData(clip);
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent chooser = Intent.createChooser(send, title);
        chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        getActivity().runOnUiThread(() -> {
          try {
            getActivity().startActivity(chooser);
            JSObject ret = new JSObject();
            ret.put("shared", true);
            call.resolve(ret);
          } catch (Exception e) {
            call.reject("no_activity");
          }
        });
      } catch (Exception e) {
        call.reject("failed");
      }
    });
  }
}
