cask "notepadmac" do
  arch arm: "aarch64", intel: "x64"

  version "2.0.3"

  on_arm do
    sha256 "db43853b292663294af69e3602627d1074a443933ee8d13eccf09c2acc74ffef"
  end
  on_intel do
    sha256 "ff4e98ac099a9a2e44a020d34e2b0a5c30a2168d402b736102b3741161652360"
  end

  url "https://github.com/kmaqsudi/NotePadMac/releases/download/app-v#{version}/NotepadMac_#{version}_#{arch}.dmg"
  name "NotepadMac"
  desc "Fast, lightweight notepad with a Dracula dark theme"
  homepage "https://github.com/kmaqsudi/NotePadMac"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on macos: ">= :big_sur"

  app "NotepadMac.app"

  # Releases are ad-hoc signed, not notarized. Clear the quarantine flag so
  # Gatekeeper does not block the first launch.
  postflight do
    system_command "/usr/bin/xattr",
                   args: ["-dr", "com.apple.quarantine", "#{appdir}/NotepadMac.app"],
                   sudo: false
  end

  zap trash: [
    "~/Library/Application Support/com.kmaqsudi.notepadmac",
    "~/Library/Caches/com.kmaqsudi.notepadmac",
    "~/Library/Preferences/com.kmaqsudi.notepadmac.plist",
    "~/Library/Saved Application State/com.kmaqsudi.notepadmac.savedState",
    "~/Library/WebKit/com.kmaqsudi.notepadmac",
  ]
end
