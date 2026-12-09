cask "notepadmac" do
  arch arm: "aarch64", intel: "x64"

  version "2.0.2"

  on_arm do
    sha256 "0000000000000000000000000000000000000000000000000000000000000000"
  end
  on_intel do
    sha256 "0000000000000000000000000000000000000000000000000000000000000000"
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
