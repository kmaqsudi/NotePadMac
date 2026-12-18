cask "salmanotes" do
  arch arm: "aarch64", intel: "x64"

  version "2.8.0"
  sha256 arm:   "a7a07bf5424110d13369757faacae2f3d2e5f3ec63c89601fa1e04d4f85c5f9e",
         intel: "220a66cb413636df15bfc244bc4213ef0706749e00e6b458ffc67043f82ef19f"

  url "https://github.com/kmaqsudi/SalmaNotes/releases/download/app-v#{version}/SalmaNotes_#{version}_#{arch}.dmg"
  name "SalmaNotes"
  desc "Notepad for Mac"
  homepage "https://github.com/kmaqsudi/SalmaNotes"

  livecheck do
    url :url
    strategy :github_latest
  end

  # The app updates itself (File → Check for Updates…).
  auto_updates true
  depends_on :macos

  app "SalmaNotes.app"

  # Releases are ad-hoc signed, not notarized. Clear the quarantine flag so
  # Gatekeeper does not block the first launch.
  postflight_steps do
    run "/usr/bin/xattr",
        args:           ["-dr", "com.apple.quarantine", "SalmaNotes.app"],
        chdir:          ".",
        writable_paths: ["SalmaNotes.app"],
        writable_base:  :appdir,
        base:           nil
  end

  # The bundle identifier and data folders kept their pre-rename names, so
  # tabs and settings carried over from NotepadMac.
  zap trash: [
    "~/Library/Application Support/com.kmaqsudi.notepad",
    "~/Library/Application Support/com.kmaqsudi.notepadmac",
    "~/Library/Caches/com.kmaqsudi.notepadmac",
    "~/Library/Preferences/com.kmaqsudi.notepadmac.plist",
    "~/Library/Saved Application State/com.kmaqsudi.notepadmac.savedState",
    "~/Library/WebKit/com.kmaqsudi.notepadmac",
  ]
end
