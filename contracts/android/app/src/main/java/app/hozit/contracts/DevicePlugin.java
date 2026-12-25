package app.hozit.contracts;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.Settings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

/** שם המכשיר, הדפסה / שמירה כ־PDF דרך מערכת ההדפסה של Android, ופתיחת מסמך באפליקציה אחרת. */
@CapacitorPlugin(name = "HozitDevice")
public class DevicePlugin extends Plugin {
    private WebView printing; // מוחזק עד שהמערכת מסיימת לקרוא את הדף

    @PluginMethod
    public void name(PluginCall call) {
        String n = Settings.Global.getString(getContext().getContentResolver(), Settings.Global.DEVICE_NAME);
        call.resolve(new JSObject().put("name", n == null || n.isEmpty() ? Build.MANUFACTURER + " " + Build.MODEL : n));
    }

    @PluginMethod
    public void print(PluginCall call) {
        String name = call.getString("name", "Hozit"), html = call.getString("html", "");
        getActivity().runOnUiThread(() -> {
            printing = new WebView(getActivity());
            printing.getSettings().setJavaScriptEnabled(false);
            printing.setWebViewClient(new WebViewClient() {
                @Override
                public void onPageFinished(WebView view, String url) {
                    view.setWebViewClient(new WebViewClient());
                    PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                    boolean landscape = html.contains("size:A4 landscape");
                    PrintAttributes.MediaSize a4 = PrintAttributes.MediaSize.ISO_A4;
                    pm.print(name, view.createPrintDocumentAdapter(name), new PrintAttributes.Builder().setMediaSize(landscape ? a4.asLandscape() : a4).build());
                    call.resolve();
                }
            });
            printing.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
        });
    }

    @PluginMethod
    public void open(PluginCall call) {
        try {
            File f = new File(Uri.parse(call.getString("path", "")).getPath()).getCanonicalFile();
            if (!f.getPath().startsWith(getContext().getCacheDir().getCanonicalPath() + File.separator)) { call.reject("קובץ לא מורשה"); return; }
            Uri u = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
            Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(u, call.getString("mime", "*/*")).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(i);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("אין במכשיר אפליקציה שפותחת את סוג הקובץ הזה");
        } catch (Exception e) {
            call.reject("לא ניתן לפתוח את הקובץ", e);
        }
    }
}
