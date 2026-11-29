/*
 * TipTube build configuration.
 * The account's own YouTube Data API key and OAuth client ID are bundled so the
 * extension works immediately after install. Users can override the API key in
 * Studio → Settings. The OAuth client secret is intentionally NOT bundled —
 * Chrome extensions must not ship secrets.
 */
self.TIPTUBE_CONFIG = {
  defaultApiKey: 'AIzaSyDxhdS7SprJOO8Wmuqv2yxvIBLtnf1Q6PU',
  defaultOAuthClientId: '92221349520-ak27nc27ot6po725q6ae2thont7smgmk.apps.googleusercontent.com',
  defaultQuotaLimit: 10000,
};
