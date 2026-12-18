import { useEffect } from 'react';
import { TabBar } from './components/TabBar';
import { MenuBar } from './components/MenuBar';
import { FormatToolbar } from './components/FormatToolbar';
import { Editor } from './components/Editor';
import { FileExplorer } from './components/FileExplorer';
import { FindReplace } from './components/FindReplace';
import { DiskChangedBar } from './components/DiskChangedBar';
import { UpdateBar } from './components/UpdateBar';
import { StatusBar } from './components/StatusBar';
import { Settings } from './components/Settings';
import { PrintDocument } from './components/PrintDocument';
import { PrintOptionsModal } from './components/PrintOptionsModal';
import { useEditorStore } from './stores/editorStore';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useTheme } from './hooks/useTheme';
import { useAutoSave } from './hooks/useAutoSave';
import { useWindowTitle } from './hooks/useWindowTitle';
import { useFileOpenEvents } from './hooks/useFileOpenEvents';
import { useSessionPersistence } from './hooks/useSessionPersistence';
import { useAppIcon } from './hooks/useAppIcon';
import { useUpdateChecks } from './hooks/useUpdateChecks';
import { useNativeMenu } from './hooks/useNativeMenu';
import './App.css';

function App() {
  const loadSession = useEditorStore((s) => s.loadSession);

  useKeyboardShortcuts();
  useTheme();
  useAutoSave();
  useWindowTitle();
  useFileOpenEvents();
  useSessionPersistence();
  useAppIcon();
  useUpdateChecks();
  useNativeMenu();

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  return (
    <>
      <div className="app">
        <TabBar />
        <div className="main-row">
          <FileExplorer />
          <div className="workspace">
            <MenuBar />
            <FormatToolbar />
            <UpdateBar />
            <FindReplace />
            <DiskChangedBar />
            <Editor />
            <StatusBar />
          </div>
        </div>
        <Settings />
        <PrintOptionsModal />
      </div>
      <PrintDocument />
    </>
  );
}

export default App;
