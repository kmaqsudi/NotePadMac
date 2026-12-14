cask "notepadmac" do
  arch arm: "aarch64", intel: "x64"

  version "2.2.0"
  sha256 arm:   "cc8dcab18f902cc4b65741de35fd3c76bed66d3bdedfd2b943fab49566f94f07",
         intel: "47d89b917e2385ec8536c1cc60faf640dd355db896afa42d3e091a77e58db13e"

  url "https://github.com/kmaqsudi/NotePadMac/releases/download/app-v#{version}/NotepadMac_#{version}_#{arch}.dmg"
  name "NotepadMac"
  desc "Fast, lightweight notepad with a Dracula dark theme"
  homepage "https://github.com/kmaqsudi/NotePadMac"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on :macos

  app "NotepadMac.app"

  # Releases are ad-hoc signed, not notarized. Clear the quarantine flag so
  # Gatekeeper does not block the first launch.
  postflight_steps do
    run "/usr/bin/xattr",
        args:           ["-dr", "com.apple.quarantine", "NotepadMac.app"],
        chdir:          ".",
        writable_paths: ["NotepadMac.app"],
        writable_base:  :appdir,
        base:           nil
  end

  zap trash: [
    "~/Library/Application Support/com.kmaqsudi.notepadmac",
    "~/Library/Caches/com.kmaqsudi.notepadmac",
    "~/Library/Preferences/com.kmaqsudi.notepadmac.plist",
    "~/Library/Saved Application State/com.kmaqsudi.notepadmac.savedState",
    "~/Library/WebKit/com.kmaqsudi.notepadmac",
  ]
end
