package gr.upscale.tasks;

import android.util.Log;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

/**
 * 6.4: το @capacitor/app δεν ήταν στο APK, άρα κανένας JS
 * backButton listener δεν έτρεχε και το Android έκλεινε την
 * εφαρμογή ακόμη και με ανοιχτές λεπτομέρειες εργασίας.
 * Εδώ το native back ρωτάει πρώτα το JS (__upscaleBackPress):
 * "handled" = έκλεισε παράθυρο/πάνελ (π.χ. λεπτομέρειες, σαν ✕),
 * "exit" = μόνο αρχική οθόνη λιστών, ελαχιστοποίηση.
 */
public class MainActivity extends BridgeActivity {

    @Override
    public void onBackPressed() {
        try {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                webView.evaluateJavascript(
                    "(window.__upscaleBackPress?window.__upscaleBackPress():'exit')",
                    value -> {
                        Log.d("UpScaleBack", "JS result=" + value);
                        if (value == null || value.contains("exit")) {
                            moveTaskToBack(true);
                        }
                    });
                return;
            }
        } catch (Exception e) {
            Log.e("UpScaleBack", "back handling failed", e);
        }
        moveTaskToBack(true);
    }
}
