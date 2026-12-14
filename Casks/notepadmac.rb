cask "notepadmac" do
  arch arm: "aarch64", intel: "x64"

  version "2.2.1"
  sha256 arm:   "dc1d8251e398ce77ee94aacd6526deaf802d7dc70a6645806dc9049901e66809",
         intel: "fffcbba7b69dad47622750abd84283d93ed279522b5f8d89a03a9fc87ac2dd50"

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
