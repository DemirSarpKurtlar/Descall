package com.descall.app;

import com.android.installreferrer.api.InstallReferrerClient;
import com.android.installreferrer.api.InstallReferrerStateListener;
import com.android.installreferrer.api.ReferrerDetails;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Google Play install referrer for the sign-up source (src/lib/installReferrer.js). Returns
 * the referrer string Play recorded for this install ("utm_source=google-play&utm_medium=organic"
 * or a campaign link's utm_* values), nothing else. The backend keeps only utm source / medium
 * / campaign and click id names (backend/lib/signupTouch.js parseInstallReferrer).
 * Resolves { referrer: "" } when Play is missing, the service is unavailable or it fails.
 */
@CapacitorPlugin(name = "DescallInstallReferrer")
public class DescallInstallReferrerPlugin extends Plugin {
  @PluginMethod
  public void get(PluginCall call) {
    final AtomicBoolean done = new AtomicBoolean(false);
    final InstallReferrerClient client;
    try {
      client = InstallReferrerClient.newBuilder(getContext()).build();
    } catch (Exception e) {
      resolveEmpty(call);
      return;
    }
    try {
      client.startConnection(new InstallReferrerStateListener() {
        @Override
        public void onInstallReferrerSetupFinished(int responseCode) {
          if (!done.compareAndSet(false, true)) return;
          JSObject result = new JSObject();
          result.put("referrer", "");
          try {
            if (responseCode == InstallReferrerClient.InstallReferrerResponse.OK) {
              ReferrerDetails details = client.getInstallReferrer();
              String referrer = details != null ? details.getInstallReferrer() : null;
              if (referrer != null) result.put("referrer", referrer.length() > 500 ? referrer.substring(0, 500) : referrer);
            }
          } catch (Exception ignored) {
            // Unavailable on this device: no referrer.
          } finally {
            try {
              client.endConnection();
            } catch (Exception ignored) {
              // already closed
            }
          }
          call.resolve(result);
        }

        @Override
        public void onInstallReferrerServiceDisconnected() {
          if (done.compareAndSet(false, true)) resolveEmpty(call);
        }
      });
    } catch (Exception e) {
      if (done.compareAndSet(false, true)) resolveEmpty(call);
    }
  }

  private static void resolveEmpty(PluginCall call) {
    JSObject result = new JSObject();
    result.put("referrer", "");
    call.resolve(result);
  }
}
