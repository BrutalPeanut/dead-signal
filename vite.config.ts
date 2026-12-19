import { defineConfig } from 'vite';
import pkg from './package.json';

const portalName = process.env.VITE_PORTAL ?? '';
// VITE_NATIVE=android builds the Google Play app's web layer (see src/native.ts); ADMOB_LIVE=1 for real ads
const nativeName = process.env.VITE_NATIVE ?? '';
const outName = portalName || nativeName;

export default defineConfig({
  base: './',
  // the settings footer shows package.json's version, so there's one place to bump it
  // __PORTAL__ = 'crazygames' builds the web-portal edition (see src/portal.ts); '' is the normal site
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __PORTAL__: JSON.stringify(portalName), __NATIVE__: JSON.stringify(nativeName), __TEST__: JSON.stringify(process.env.VITE_TEST === '1'), __ADMOB_LIVE__: JSON.stringify(process.env.ADMOB_LIVE === '1') },
  plugins: [
    {
      // portal edition: load the portal's SDK first, and drop the site-only tags
      name: 'portal-html',
      transformIndexHtml(html: string) {
        // preview site: keep it out of search results and don't claim the real page's canonical URL
        if (process.env.VITE_TEST === '1') return html.replace(/\s*<link rel="canonical"[^>]*>/, '').replace('</title>', '</title>\n    <meta name="robots" content="noindex, nofollow" />');
        if (nativeName)
          // the app ships its own files: no web manifest, canonical link or install prompt
          return html.replace(/\s*<link rel="manifest"[^>]*>/, '').replace(/\s*<link rel="canonical"[^>]*>/, '');
        if (!portalName) return html;
        const out = html.replace(/\s*<link rel="manifest"[^>]*>/, '').replace(/\s*<link rel="canonical"[^>]*>/, '');
        if (portalName !== 'crazygames') return out; // itch.io / Newgrounds: no SDK to load
        return out.replace('</title>', '</title>\n    <script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>');
      },
    },
  ],
  // rigged character models (Option D) are imported as assets
  assetsInclude: ['**/*.glb'],
  build: {
    target: 'es2020',
    outDir: outName ? `dist-${outName}` : 'dist',
    // inline small images/sounds, but ship fonts as cached files (the single-file build inlines them itself)
    assetsInlineLimit: (file: string) => (/\.(woff2?|ttf)$/.test(file) ? false : undefined),
  },
  server: { host: true },
});
