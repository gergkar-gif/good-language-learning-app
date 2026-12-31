package uk.me.parlour.app;

import android.os.Bundle;
import android.view.View;
import androidx.activity.EdgeToEdge;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // super.onCreate sets AppTheme_NoActionBar before DecorView is created;
        // calling EdgeToEdge.enable first touches DecorView under the launch theme.
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        // SystemBars.insetsHandling is disabled in capacitor.config.json so its
        // DecorView listener cannot strip native padding when viewport-fit=cover
        // is detected on WebView >= 140. Pad android.R.id.content directly for
        // system bars, display cutout, and IME.
        View content = findViewById(android.R.id.content);
        if (content != null) {
            ViewCompat.setOnApplyWindowInsetsListener(content, (v, insets) -> {
                Insets bars = insets.getInsetsIgnoringVisibility(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
                boolean imeVisible = insets.isVisible(WindowInsetsCompat.Type.ime());
                int bottom = imeVisible ? Math.max(bars.bottom, ime.bottom) : bars.bottom;

                v.setPadding(bars.left, bars.top, bars.right, bottom);
                return new WindowInsetsCompat.Builder(insets)
                    .setInsets(
                        WindowInsetsCompat.Type.systemBars()
                            | WindowInsetsCompat.Type.displayCutout()
                            | WindowInsetsCompat.Type.ime(),
                        Insets.of(0, 0, 0, 0)
                    )
                    .setVisible(WindowInsetsCompat.Type.ime(), false)
                    .build();
            });
            ViewCompat.requestApplyInsets(content);
        }
    }
}
