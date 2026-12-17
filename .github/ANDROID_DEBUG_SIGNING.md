# Stable Android debug signing

The Android workflow restores `$HOME/.android/debug.keystore` from the repository Actions secret
`TATBIQI_DEBUG_KEYSTORE_BASE64` when that secret is configured. This keeps the APK signature
stable between CI builds, so Android can update an already installed debug build instead of
reporting a package-signature conflict.

Generate the key **once** on a trusted computer with Android `keytool`:

```sh
keytool -genkeypair -v \
  -keystore tatbiqi-debug.keystore \
  -storepass android \
  -alias androiddebugkey \
  -keypass android \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=Android Debug,O=Android,C=US"

base64 -w0 tatbiqi-debug.keystore
```

Copy the complete Base64 output, then open the GitHub repository:
**Settings → Secrets and variables → Actions → New repository secret**.
Set the name to `TATBIQI_DEBUG_KEYSTORE_BASE64` and paste the Base64 value.

Keep the keystore and its Base64 value private. Never commit either into the repository.
If the secret is absent, CI still builds with the runner's temporary debug key and prints a
warning; those builds are not guaranteed to update an APK signed by another runner.

This is only a debug-install continuity key, not a production release-signing key.
