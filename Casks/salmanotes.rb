cask "salmanotes" do
  arch arm: "aarch64", intel: "x64"

  version "2.5.0"
  sha256 arm:   "fa81e6bab7fe35cba269e6919f6103e322dff35c87fd3df05d37946f233ea1bc",
         intel: "514f1c1f95a1b4b6ff544754ec1dba3772b8eb839036fb51843061640e9ffcd8"

  url "https://github.com/kmaqsudi/SalmaNotes/releases/download/app-v#{version}/SalmaNotes_#{version}_#{arch}.dmg"
  name "SalmaNotes"
  desc "Notepad for Mac"
  homepage "https://github.com/kmaqsudi/SalmaNotes"

  livecheck do
    url :url
    strategy :github_latest
  end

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
