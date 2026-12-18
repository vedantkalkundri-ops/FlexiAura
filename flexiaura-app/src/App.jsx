import {
  selectFolder,
  getDirectoryContents,
  approveDirectory,
  revokeDirectory,
  openFile,
  searchFiles,
  readTextPreview,
  readImagePreview
} from "./features/system-control/services/fileService.js";

import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getSystemInfo } from "./features/system-control/services/systemService";
import ConnectedChatPanel from "./features/chat/ConnectedChatPanel";
import CompanionPanel from "./features/companion/components/CompanionPanel";
import FloatingAssistant from "./features/companion/components/FloatingAssistant";
import Sidebar from "./shared/Sidebar";
import Topbar from "./shared/Topbar";
import SettingsPanel from "./shared/SettingsPanel";
import WorkspacePanel from "./features/contextual-panels/components/WorkspacePanel";
import "./styles/dashboard.css";
import "./App.css";
import { getMemoryInfo } from "./features/system-control/services/memoryService";
import { getCpuInfo } from "./features/system-control/services/cpuService";
import { launchApplication } from "./features/system-control/services/applicationService";
import {
  captureScreen,
  setScreenCapturePermission,
  getScreenCapturePermission
} from "./features/screen-vision/services/screenVisionService.js";
import { convertFileSrc } from "@tauri-apps/api/core";

function formatFileSize(bytes) {
  if (bytes == null) return "—";

  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 ** 2) {
    return `${(bytes / 1024).toFixed(2)} KB`;
  }

  if (bytes < 1024 ** 3) {
    return `${(bytes / 1024 ** 2).toFixed(2)} MB`;
  }

  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

function formatModifiedAt(timestamp) {
  if (timestamp == null) return "Unknown";

  return new Date(timestamp * 1000).toLocaleString();
}

function App() {
  const [activeView, setActiveView] = useState("assistant");
  const [showHistory, setShowHistory] = useState(false);
  const [showWorkspacePanel, setShowWorkspacePanel] = useState(true);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [theme, setTheme] = useState("dark");
  const [companionNotice, setCompanionNotice] = useState("");
  const [companionState, setCompanionState] = useState("idle");
  const [newChatToken, setNewChatToken] = useState(0);
  //System info and Greet
  const [greetMsg, setGreetMsg] = useState("");
  const [name, setName] = useState("");
  const [systemInfo, setSystemInfo] = useState(null);
  const [error, setError] = useState("");

  async function greet() {
    setGreetMsg(await invoke("greet", { name }));
  }

  async function fetchSystemInfo() {
    try {
      setError("");
      const info = await getSystemInfo();
      setSystemInfo(info);
    } catch (err) {
      setError(String(err));
    }
  }
  
  //Memory Service
  const [memoryInfo, setMemoryInfo] = useState(null);
  const [memoryError, setMemoryError] = useState("");

  async function fetchMemoryInfo() {
    try {
      setMemoryError("");
      const info = await getMemoryInfo();
      setMemoryInfo(info);
    } catch (error) {
      setMemoryError(String(error));
    }
  }

  //CPU Service
  const [cpuInfo, setCpuInfo] = useState(null);
  const [cpuError, setCpuError] = useState("");

  async function fetchCpuInfo() {
    try {
      setCpuError("");
      const info = await getCpuInfo();
      setCpuInfo(info);
    } catch (error) {
      setCpuError(String(error));
    }
  }

  useEffect(() => {
    fetchSystemInfo();

    // Fetch information immediately when the app opens
    fetchMemoryInfo();
    fetchCpuInfo();

    // Automatically refresh every 2 seconds
    const intervalId = setInterval(() => {
      fetchMemoryInfo();
      fetchCpuInfo();
    }, 2000);

    // Stop monitoring when the component is removed
    return () => {
      clearInterval(intervalId);
    };
  }, []);

  //launch application
  const [applicationStatus, setApplicationStatus] = useState("");
  const [applicationError, setApplicationError] = useState("");

  async function handleLaunchApplication(appId) {
    try {
      setApplicationError("");
      setApplicationStatus("");

      const result = await launchApplication(appId);
      setApplicationStatus(result);
    } catch (error) {
      setApplicationError(String(error));
    }
  }

  //fileServices
  const [selectedFolder, setSelectedFolder] = useState("");
  const [files, setFiles] = useState([]);
  const [fileManagerError, setFileManagerError] = useState("");
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [approvedRoot, setApprovedRoot] = useState("");

  async function handleSelectFolder() {
    try {
      setFileManagerError("");

      const folderPath = await selectFolder();

      // User cancelled the folder picker
      if (!folderPath) {
        return;
      }

      setIsLoadingFiles(true);

      const approvedPath = await approveDirectory(folderPath);

      const contents = await getDirectoryContents(approvedPath);

      setApprovedRoot(approvedPath);
      setSelectedFolder(approvedPath);
      setFiles(contents);
      setSearchResults([]);
      setSearchQuery("");
    } catch (error) {
      setFileManagerError(String(error));
      setFiles([]);
    } finally {
      setIsLoadingFiles(false);
    }
  }

  async function navigateToFolder(path) {
    try {
      setFileManagerError("");
      setIsLoadingFiles(true);

      const contents = await getDirectoryContents(path);

      setSelectedFolder(path);
      setFiles(contents);
      setSearchResults([]);
    } catch (error) {
      setFileManagerError(String(error));
    } finally {
      setIsLoadingFiles(false);
    }
  }

  async function navigateBack() {
    if (!selectedFolder || !approvedRoot) return;

    const currentPath = selectedFolder.replace(/[\\/]+$/, "");
    const rootPath = approvedRoot.replace(/[\\/]+$/, "");

    // Prevent navigation outside the approved folder
    if (currentPath.toLowerCase() === rootPath.toLowerCase()) {
      return;
    }

    const lastSeparator = Math.max(
      currentPath.lastIndexOf("\\"),
      currentPath.lastIndexOf("/")
    );

    if (lastSeparator < 0) return;

    const parentPath = currentPath.substring(0, lastSeparator);

    await navigateToFolder(parentPath);
  }

  async function handleRevokeDirectory() {
    if (!approvedRoot) return;

    try {
      setFileManagerError("");

      await revokeDirectory(approvedRoot);

      setApprovedRoot("");
      setSelectedFolder("");
      setFiles([]);
      setSearchQuery("");
      setSearchResults([]);
    } catch (error) {
      setFileManagerError(String(error));
    }
  }

  async function handleOpenFile(path) {
    try {
      setFileManagerError("");

      await openFile(path);
    } catch (error) {
      setFileManagerError(String(error));
    }
  }

  async function handlePreviewFile(path, fileName) {
    try {
      setPreviewError("");
      setPreviewContent("");
      setPreviewFileName(fileName);
      setIsPreviewLoading(true);

      const content = await readTextPreview(path);

      setPreviewContent(content);
    } catch (error) {
      setPreviewError(String(error));
    } finally {
      setIsPreviewLoading(false);
    }
  }

  async function handlePreviewImage(path, fileName) {
    try {
      setImagePreviewError("");
      setImagePreviewName(fileName);
      setIsImagePreviewLoading(true);

      const result = await readImagePreview(path);

      // Decode Base64 image data.
      const binary = atob(result.data);
      const bytes = new Uint8Array(binary.length);

      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }

      // Create a temporary browser image URL.
      const blob = new Blob([bytes], {
        type: result.mimeType
      });

      const imageUrl = URL.createObjectURL(blob);

      setImagePreviewUrl((previousUrl) => {
        if (previousUrl) {
          URL.revokeObjectURL(previousUrl);
        }

        return imageUrl;
      });
    } catch (error) {
      setImagePreviewError(String(error));
      setImagePreviewUrl("");
    } finally {
      setIsImagePreviewLoading(false);
    }
  }

  

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);

  async function handleSearchFiles() {
    if (!selectedFolder || !searchQuery.trim()) {
      setFileManagerError("Enter a filename to search.");
      return;
    }

    try {
      setFileManagerError("");
      setIsSearching(true);

      const results = await searchFiles(
        selectedFolder,
        searchQuery
      );

      setSearchResults(results);
    } catch (error) {
      setSearchResults([]);
      setFileManagerError(String(error));
    } finally {
      setIsSearching(false);
    }
  }
  
  //Text preview
  const [previewContent, setPreviewContent] = useState("");
  const [previewFileName, setPreviewFileName] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  
  // Image Preview
  const [imagePreviewUrl, setImagePreviewUrl] = useState("");
  const [imagePreviewName, setImagePreviewName] = useState("");
  const [imagePreviewError, setImagePreviewError] = useState("");
  const [isImagePreviewLoading, setIsImagePreviewLoading] = useState(false);

  useEffect(() => {
    return () => {
      if (imagePreviewUrl) {
        URL.revokeObjectURL(imagePreviewUrl);
      }
    };
  }, [imagePreviewUrl]);

  // Screen Vision
  const [screenCaptureInfo, setScreenCaptureInfo] = useState(null);
  const [screenCaptureError, setScreenCaptureError] = useState("");
  const [isCapturingScreen, setIsCapturingScreen] = useState(false);

  async function handleCaptureScreen() {
    try {
      setScreenCaptureError("");
      setIsCapturingScreen(true);
      setScreenCaptureInfo(null);

      const result = await captureScreen();

      setScreenCaptureInfo(result);
      setScreenPreviewUrl(convertFileSrc(result.imagePath));
    } catch (error) {
      setScreenCaptureError(String(error));
    } finally {
      setIsCapturingScreen(false);
    }
  }

  //capture display
  const [screenPreviewUrl, setScreenPreviewUrl] = useState("");

  const [screenPermission, setScreenPermission] = useState(false);

  async function handleScreenPermission(enabled) {
    try {
      setScreenCaptureError("");

      const result = await setScreenCapturePermission(enabled);

      setScreenPermission(result);

      if (!result) {
        setScreenCaptureInfo(null);
        setScreenPreviewUrl("");
      }
    } catch (error) {
      setScreenCaptureError(String(error));
    }
  }

  useEffect(() => {
    async function syncScreenPermission() {
      try {
        const permission = await getScreenCapturePermission();
        setScreenPermission(permission);
      } catch (error) {
        console.error(
          "Failed to sync screen permission:",
          error
        );
        setScreenPermission(false);
      }
    }

    syncScreenPermission();
  }, []);



  return (
    <div className={`fa-app-shell ${theme}`}>
      <Sidebar
        handleNewChat={() => { setActiveView("assistant"); setShowHistory(false); setNewChatToken((token) => token + 1); }}
        showHistory={showHistory}
        setShowHistory={setShowHistory}
        systemName={systemInfo?.hostname}
        activeView={activeView}
        onOpenAssistant={() => { setActiveView("assistant"); setShowHistory(false); }}
        onOpenHistory={() => { setActiveView("assistant"); setShowHistory(true); }}
        onOpenSettings={() => setIsSettingsOpen(true)}
        showWorkspacePanel={showWorkspacePanel}
        onToggleWorkspace={() => setShowWorkspacePanel((visible) => !visible)}
        onOpenTools={() => { setActiveView("tools"); setShowHistory(false); }}
      />
      <div className="fa-app-content">
        <Topbar showHistory={activeView === "assistant" && showHistory} isTools={activeView === "tools"} />
        {activeView === "tools" ? (
          <main className="tools-view">
      <h1>FlexiAura</h1>
      <p>AI Desktop Assistant</p>

      {/* SYSTEM INFO */}

      <hr />

      <section>
        <h2>Rust Connection Test</h2>

        <button onClick={fetchSystemInfo}>
          Get System Information
        </button>

        {systemInfo && (
          <div>
            <p>Operating System: {systemInfo.operatingSystem}</p>
            <p>Architecture: {systemInfo.architecture}</p>
            <p>Hostname: {systemInfo.hostname}</p>
            <p>App Status: {systemInfo.appStatus}</p>
          </div>
        )}

        {error && <p>Error: {error}</p>}
      </section>

      <hr />

      {/* GREET*/}

      <section>
        <h2>Greet Test</h2>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            greet();
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
            placeholder="Enter a name..."
          />
          <button type="submit">Greet</button>
        </form>

        <p>{greetMsg}</p>
      </section>

      {/* RAM MONITORING */}

      <section>
        <h2>RAM Monitoring</h2>

        <button onClick={fetchMemoryInfo}>
          Check RAM Usage
        </button>

        {memoryInfo && (
          <div>
            <p>
              Total RAM: {(memoryInfo.totalMemory / 1024 ** 3).toFixed(2)} GB
            </p>

            <p>
              Used RAM: {(memoryInfo.usedMemory / 1024 ** 3).toFixed(2)} GB
            </p>

            <p>
              Available RAM: {(memoryInfo.availableMemory / 1024 ** 3).toFixed(2)} GB
            </p>

            <p>
              RAM Usage: {memoryInfo.usagePercentage.toFixed(2)}%
            </p>
          </div>
        )}

        {memoryError && <p>Error: {memoryError}</p>}
      </section>

      
      <hr />

      {/* CPU MONITORING */}
      
      <section>
        <h2>CPU Monitoring</h2>

        <button onClick={fetchCpuInfo}>
          Check CPU Usage
        </button>

        {cpuInfo && (
          <div>
            <p>CPU Name: {cpuInfo.cpuName}</p>
            <p>CPU Usage: {cpuInfo.cpuUsage.toFixed(2)}%</p>
            <p>Logical Processors: {cpuInfo.coreCount}</p>
            <p>Frequency: {(cpuInfo.frequency / 1000).toFixed(2)} GHz</p>
          </div>
        )}

        {cpuError && <p>Error: {cpuError}</p>}
      </section>

      <hr />

      {/* application control */}

      <section>
        <h2>Application Control</h2>

        <button onClick={() => handleLaunchApplication("notepad")}>
          Open Notepad
        </button>

        <button onClick={() => handleLaunchApplication("calculator")}>
          Open Calculator
        </button>

        {applicationStatus && (
          <p>{applicationStatus}</p>
        )}

        {applicationError && (
          <p>Error: {applicationError}</p>
        )}
      </section>

      <hr />

      {/* File manager */}

      <section>
        <h2>File Manager</h2>

        <button onClick={handleSelectFolder}>
          Browse Folder
        </button>

        {selectedFolder && (
          <div>
            <hr />

            <h3>Search Files and Folders</h3>

            <input
              type="text"
              placeholder="Enter filename or folder name..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  handleSearchFiles();
                }
              }}
            />

            <button
              onClick={handleSearchFiles}
              disabled={isSearching || !searchQuery.trim()}
            >
              {isSearching ? "Searching..." : "Search"}
            </button>

            <button
              onClick={() => {
                setSearchQuery("");
                setSearchResults([]);
              }}
            >
              Clear
            </button>

            {searchResults.length > 0 && (
              <div>
                <h4>Search Results ({searchResults.length})</h4>

                {searchResults.map((file) => (
                  <div
                    key={file.path}
                    style={{
                      padding: "10px",
                      margin: "8px 0",
                      border: "1px solid #888",
                      borderRadius: "8px"
                    }}
                  >
                    <div>
                      {file.isDirectory ? "📁" : "📄"}{" "}

                      <button
                        onClick={() => {
                          if (file.isDirectory) {
                            navigateToFolder(file.path);
                          } else {
                            handleOpenFile(file.path);
                          }
                        }}
                      >
                        {file.name}
                      </button>

                      {!file.isDirectory &&
                        ["txt", "md", "json", "csv", "log"].includes(
                          (file.extension || "").toLowerCase()
                        ) && (
                          <button
                            type="button"
                            onClick={() => handlePreviewFile(file.path, file.name)}
                          >
                            Preview
                          </button>
                        )
                      }

                      {!file.isDirectory &&
                        ["png", "jpg", "jpeg", "webp"].includes(
                          (file.extension || "").toLowerCase()
                        ) && (
                          <button
                            type="button"
                            onClick={() => handlePreviewImage(file.path, file.name)}
                          >
                            Preview Image
                          </button>
                        )
                      }

                    </div>

                    <small>
                      <div>Path: {file.path}</div>
                      <div>Type: {file.isDirectory ? "Folder" : (file.extension || "Unknown")}</div>
                      <div>Size: {file.isDirectory ? "—" : formatFileSize(file.size)}</div>
                      <div>Modified: {formatModifiedAt(file.modifiedAt)}</div>
                    </small>
                  </div>
                ))}
              </div>
            )}

            {!isSearching &&
              searchQuery.trim() &&
              searchResults.length === 0 && (
                <p>No matching files or folders found.</p>
              )}
          </div>
        )}

        {selectedFolder && (
          <div>
            <p>
              <strong>Approved Folder:</strong> {approvedRoot}
            </p>

            <p>
              <strong>Current Location:</strong> {selectedFolder}
            </p>

            <button
              onClick={navigateBack}
              disabled={
                selectedFolder.replace(/[\\/]+$/, "").toLowerCase() ===
                approvedRoot.replace(/[\\/]+$/, "").toLowerCase()
              }
            >
              ← Back
            </button>

            <button
              onClick={handleRevokeDirectory}
              disabled={!approvedRoot}
            >
              Revoke Folder Access
            </button>
          </div>
        )}

        {selectedFolder && (
          <div>
            <h3>Selected Folder</h3>
            <p>{selectedFolder}</p>
          </div>
        )}

        {isLoadingFiles && <p>Loading files...</p>}

        {files.length > 0 && (
          <div>
            <h3>Folder Contents</h3>

            {files.map((file) => (
              <div
                key={file.path}
                style={{
                  padding: "10px",
                  margin: "8px 0",
                  border: "1px solid #888",
                  borderRadius: "8px"
                }}
              >
                <p>
                  {file.isDirectory ? "📁" : "📄"}{" "}

                  <button
                    type="button"
                    onClick={() => {
                      if (file.isDirectory) {
                        navigateToFolder(file.path);
                      } else {
                        handleOpenFile(file.path);
                      }
                    }}
                  >
                    {file.name}
                  </button>

                </p>
                
                {!file.isDirectory &&
                  ["txt", "md", "json", "csv", "log"].includes(
                    (file.extension || "").toLowerCase()
                  ) && (
                    <button
                      type="button"
                      onClick={() => handlePreviewFile(file.path, file.name)}
                    >
                      Preview
                    </button>
                  )
                }

                {!file.isDirectory &&
                  ["png", "jpg", "jpeg", "webp"].includes(
                    (file.extension || "").toLowerCase()
                  ) && (
                    <button
                      type="button"
                      onClick={() => handlePreviewImage(file.path, file.name)}
                    >
                      Preview Image
                    </button>
                  )
                }


                <small>
                  <div>Type: {file.isDirectory ? "Folder" : (file.extension || "Unknown")}</div>
                  <div>Size: {file.isDirectory ? "—" : formatFileSize(file.size)}</div>
                  <div>Modified: {formatModifiedAt(file.modifiedAt)}</div>
                </small>
              </div>
            ))}
          </div>
        )}

        {selectedFolder && files.length === 0 && !isLoadingFiles && (
          <p>This folder is empty.</p>
        )}

        {(previewFileName || isPreviewLoading || previewError) && (
          <div
            style={{
              marginTop: "20px",
              padding: "16px",
              border: "1px solid #888",
              borderRadius: "10px",
              textAlign: "left"
            }}
          >
            <h3>File Preview</h3>

            {previewFileName && (
              <p>
                <strong>File:</strong> {previewFileName}
              </p>
            )}

            {isPreviewLoading && <p>Loading preview...</p>}

            {previewError && (
              <p style={{ color: "red" }}>{previewError}</p>
            )}

            {!isPreviewLoading && !previewError && (
              <pre
                style={{
                  whiteSpace: "pre-wrap",
                  overflowWrap: "anywhere",
                  maxHeight: "400px",
                  overflowY: "auto",
                  padding: "12px",
                  background: "#eeeeee",
                  color: "#111111",
                  borderRadius: "6px"
                }}
              >
                {previewContent}
              </pre>
            )}

            <button
              type="button"
              onClick={() => {
                setPreviewContent("");
                setPreviewFileName("");
                setPreviewError("");
              }}
            >
              Close Preview
            </button>
          </div>
        )}

        {fileManagerError && (
          <p>Error: {fileManagerError}</p>
        )}

        {(imagePreviewName || isImagePreviewLoading || imagePreviewError) && (
          <div
            style={{
              marginTop: "20px",
              padding: "16px",
              border: "1px solid #888",
              borderRadius: "10px",
              textAlign: "left"
            }}
          >
            <h3>Image Preview</h3>

            {imagePreviewName && (
              <p>
                <strong>File:</strong> {imagePreviewName}
              </p>
            )}

            {isImagePreviewLoading && <p>Loading image...</p>}

            {imagePreviewError && (
              <p style={{ color: "red" }}>{imagePreviewError}</p>
            )}

            {imagePreviewUrl && !isImagePreviewLoading && (
              <img
                src={imagePreviewUrl}
                alt={imagePreviewName}
                style={{
                  display: "block",
                  maxWidth: "100%",
                  maxHeight: "450px",
                  objectFit: "contain",
                  border: "1px solid #555",
                  borderRadius: "8px"
                }}
              />
            )}

            <button
              type="button"
              onClick={() => {
                setImagePreviewUrl("");
                setImagePreviewName("");
                setImagePreviewError("");
              }}
            >
              Close Image Preview
            </button>
          </div>
        )}

        
      </section>

      <hr />

      {/* SCREEN VISION */}

      <section>
        <h2>Screen Vision</h2>

        <p>Capture your primary monitor when requested.</p>
        <p>
          Screen Capture Permission:{" "}
          {screenPermission ? "Enabled" : "Disabled"}
        </p>

        <button
          onClick={() => handleScreenPermission(true)}
          disabled={screenPermission}
        >
          Enable Screen Capture
        </button>

        <button
          onClick={() => handleScreenPermission(false)}
          disabled={!screenPermission}
        >
          Disable Screen Capture
        </button>

        <button
          onClick={handleCaptureScreen}
          disabled={!screenPermission || isCapturingScreen}
        >
          {isCapturingScreen ? "Capturing..." : "Capture Screen"}
        </button>

        {screenCaptureInfo && (
          <div>
            <h3>Screenshot Captured Successfully</h3>

            <p>
              Image Path: {screenCaptureInfo.imagePath}
            </p>

            <p>
              Resolution: {screenCaptureInfo.width} × {screenCaptureInfo.height}
            </p>
          </div>
        )}

        {screenPreviewUrl && (
          <div>
            <h3>Screenshot Preview</h3>

            <img
              src={screenPreviewUrl}
              alt="Captured screen preview"
              style={{
                width: "100%",
                maxWidth: "900px",
                height: "auto",
                border: "1px solid #555",
                borderRadius: "8px"
              }}
            />
          </div>
        )}

        {screenCaptureError && (
          <p>Error: {screenCaptureError}</p>
        )}
      </section>          </main>
        ) : (
          <main className="assistant-screen">
            <div className="assistant-chat-column">
              <ConnectedChatPanel showHistory={showHistory} setShowHistory={setShowHistory} newChatToken={newChatToken} />
            </div>
            {!showHistory && (
              <>
                <CompanionPanel
                  companionState={companionState}
                  notice={companionNotice}
                  handleWhatCanYouDo={() => setCompanionNotice("I can answer questions and help with everyday tasks. Try a message in the chat.")}
                  handleTalkToAura={() => document.querySelector(".chat-input-area input")?.focus()}
                />
                {showWorkspacePanel && <WorkspacePanel />}
              </>
            )}
          </main>
        )}
      </div>
      <FloatingAssistant
        showOrb={!window.__TAURI_INTERNALS__}
        renderPopup={!window.__TAURI_INTERNALS__}
        autoStartWakeWord={Boolean(window.__TAURI_INTERNALS__)}
        onStateChange={setCompanionState}
      />
      <SettingsPanel isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} theme={theme} setTheme={setTheme} />
    </div>
  );
}

export default App;
