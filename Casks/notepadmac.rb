cask "notepadmac" do
  arch arm: "aarch64", intel: "x64"

  version "2.0.2"

  on_arm do
    sha256 "4d3718976dd9b0e683ebf2cfdb857b23248ebc9609fe53e098c45d15eaa992a0"
  end
  on_intel do
    sha256 "937663220db3ae5025327a67d543220a2c3d535dce9f1f063186aab5d89f9a06"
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
