cask "notepadmac" do
  arch arm: "aarch64", intel: "x64"

  version "2.1.0"
  sha256 arm:   "f14684c3ad4bd7a168205a617d718961c8203c072d536fb953310a17cccfbd7b",
         intel: "951772e9319899e42ae2155c75818f38e9cf04a5232dad594fe5f2acc7bceef9"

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
