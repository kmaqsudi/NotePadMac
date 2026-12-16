cask "salmanotes" do
  arch arm: "aarch64", intel: "x64"

  version "2.5.1"
  sha256 arm:   "974c4568b26b1038aae08882b0d177dccb2cf05acea3e250a94f92d28da2c2a1",
         intel: "8b670bad0fe95f4836e5432320b0aa327888f7ceec310825ad368d44551c5aae"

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
