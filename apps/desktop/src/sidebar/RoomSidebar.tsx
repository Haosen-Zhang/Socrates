import { Tooltip } from "../foundation";
import { useRoomActions } from "./roomActions";
import { Popover } from "@base-ui/react/popover";
import { memo, useMemo, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { Box, Check, ChevronDown, ChevronRight, FolderPlus, Layers, Pin, Search, X } from "lucide-react";
import type { WorkSurface } from "../work/workbench";
import type { WorkContext } from "../work/workNavigation";
import type { ConversationSession, WorkspaceRecord } from "@socrates/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { SettingsSection } from "../settings/settingsOverlay";
import { ROOM_SIDEBAR_KEYS, useStorePick } from "../selectors";
import { useStore, useT } from "../store";
import PixelIcon from "../PixelIcon";
import ModeSegmented from "./ModeSegmented";
import PanelResizeHandle from "../layout/PanelResizeHandle";
import { searchSidebar, topLevelRooms, workspaceGroups, type SidebarRoom } from "./sidebarLists";
import { useRoomStatus } from "../useRoomStatus";
import { SidebarEntityMenu, RenameDialog, type MenuState, type RenameTarget } from "./SidebarActions";

type SidebarEntry = SidebarRoom & { source: "room" | "session" };
export type RoomCreation = false | { presetWorkspaceId: string | null };
function RoomStatus({session}: {session: ConversationSession}) {
  const key = useRoomStatus(session);
  const t = useT();
  if (["task_status_idle", "task_status_completed", "route_status_completed"].includes(key)) return null;
  return <span className="wb-status" title={t(key)}>{t(key)}</span>;
}

export default memo(function RoomSidebar({collapsed,surface,projectId,onStudio,onContext,sceneNavigation,onCreate,onOpenSettings,onCollab,onNavigateRoom,width,maxWidth,onResize,onCommit}: {
  collapsed: boolean;
  surface: WorkSurface;
  projectId: string | null;
  onStudio: (project: string | null) => void;
  onContext: (context: WorkContext) => void;
  sceneNavigation: (element: HTMLDivElement | null) => void;
  onCreate: Dispatch<SetStateAction<RoomCreation>>;
  onOpenSettings: (section?: SettingsSection) => void;
  onCollab: (id: string) => void;
  onNavigateRoom: () => void;
  width: number; maxWidth: number; onResize: (width: number) => void; onCommit: (width: number) => void;
}) {
  const {rooms,agents,sessions,workspaces,currentRoomId,currentSessionId,selectRoom,selectAgentSession,setActiveWorkspace,roomNavigation,setAppMode} = useStorePick(...ROOM_SIDEBAR_KEYS);
  const mode=roomNavigation.mode;
  const work = mode === "cowork";
  const [searching, setSearching] = useState(false);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [showNative, setShowNative] = useState<boolean | null>(null);
  const roomsVisible = !work || searching || (showNative ?? (surface === "rooms" ||
    sessions.some(session => session.kind === "cowork" && !session.archived &&
      !["idle","failed","completed","cancelled"].includes(session.status))));
  const t=useT();
  const [menu,setMenu]=useState<MenuState|null>(null);
  const [renameTarget,setRenameTarget]=useState<RenameTarget|null>(null);
  const [sidebarError,setSidebarError]=useState<string|null>(null);
  const [archivedByMode,setArchivedByMode]=useState({chat:false,cowork:false});
  const showArchived=archivedByMode[mode];
  const setShowArchived=(value:SetStateAction<boolean>)=>setArchivedByMode(current=>({...current,[mode]:typeof value === "function" ? value(current[mode]) : value}));
  const [queries,setQueries]=useState({chat:"",cowork:""});
  const query=queries[mode];
  const setQuery=(value:string)=>setQueries(current=>({...current,[mode]:value}));
  const [foldedGroups,setFoldedGroups]=useState<string[]>([]);
  // 侧栏统一视图：历史 rooms 与 workspace sessions 折算成同一种行，
  // source 决定点击走 selectRoom 还是 selectAgentSession。
  const allEntries = useMemo<SidebarEntry[]>(() => [
    ...rooms.filter(room=>!sessions.some(session=>session.id === room.id || session.legacyRoomId === room.id)).map((room) => ({ id: room.id, name: room.name, kind: "chat" as const, workspaceId: null, archived: room.archived, source: "room" as const })),
    ...sessions.map((session) => ({ id: session.id, name: session.title, kind: session.kind, workspaceId: session.workspaceId, archived: session.archived, source: "session" as const })),
  ], [rooms, sessions]);

  const entries=useMemo(()=>allEntries.filter(entry=>entry.kind === mode),[allEntries,mode]);
  const actions=useRoomActions(entries,workspaces,onStudio,onCollab,onNavigateRoom);
  const memberNamesByRoom = useMemo(() => {
    const named = (ids: string[]) => ids.map((id) => agents.find((agent) => agent.id === id)?.nickname ?? "");
    return Object.fromEntries([
      ...rooms.map((room) => [room.id, named(room.agentIds)] as const),
      ...sessions.map((session) => [session.id, named(session.agents.map((agent) => agent.agentId))] as const),
    ]);
  }, [rooms, sessions, agents]);

  const openEntry = (entry: SidebarEntry) => {
    setSidebarError(null);
    actions.markRead(entry.id);
    onNavigateRoom();
    void (entry.source === "room" ? selectRoom(entry.id) : selectAgentSession(entry.id))
      .catch(cause=>setSidebarError(String(cause)));
  };

  const openProject = async () => {
    setSidebarError(null);
    const folder = await open({directory:true,multiple:false,title:t("work_open_project")});
    if (folder) onStudio((await useStore.getState().registerWorkspacePath(folder)).id);
  };
  const chooseProject = (id: string | null) => {
    setSidebarError(null);
    onStudio(id);
  };

  const searchHits = searchSidebar(query, {
    rooms: entries,
    workspaces: (mode === "cowork" ? workspaces : []).map((workspace) => ({ ...workspace, path: workspace.canonicalPath })),
    memberNamesByRoom,
  });
  const topLevelEntries = useMemo(() => topLevelRooms(entries, workspaces) as SidebarEntry[], [entries, workspaces]);
  const projectGroups = useMemo(() => work ? workspaceGroups(entries, workspaces) : [], [entries, workspaces,work]);
  const currentGroup = projectGroups.find(group => group.workspace.id === projectId);
  const currentWorkspace = workspaces.find((item) => item.id === projectId);

  const archivedRooms = mode === "chat" ? rooms.filter((r) => r.archived && !sessions.some(session=>session.id === r.id || session.legacyRoomId === r.id)) : [];
  const archivedSessions = sessions.filter((session) => session.archived && session.kind === mode);
  const archivedWorkspaces = mode === "cowork" ? workspaces.filter((workspace) => workspace.archived) : [];

  const entryRow = (entry: SidebarEntry) => {
    const active = surface === "rooms" && entry.id === (entry.source === "room" ? currentRoomId : currentSessionId);
    const mark=actions.marks[entry.id];
    const session=sessions.find(item=>item.id===entry.id);
    return (
      <div
        key={`${entry.source}-${entry.id}`}
        className={`pixel-room-row group flex cursor-pointer items-center gap-2 px-2 py-2 text-sm ${active ? "is-active" : ""} ${entry.archived ? "opacity-60" : ""}`}
        onContextMenu={event=>actions.show(event,entry,session)}
      >
        <Tooltip label={entry.name} disabled={actions.isOpen}>
        <button type="button" onClick={() => openEntry(entry)} aria-current={active ? "page" : undefined} className="wb-room-link">
          {mark?.pinned?<Pin size={15}/>:<PixelIcon name={work ? "robot" : "chat"} size={16} />}
          {mark?.unread&&<i className="sc-unread" role="img" aria-label={t("conversation_unread_badge")}/>}
          <span className="min-w-0 flex-1 truncate">{entry.name}</span>
          {session && <RoomStatus session={session}/>}
        </button>
        </Tooltip>
        {!collapsed && (
            <button
              aria-label={t("conversation_more", { name: entry.name })}
              className={`pixel-room-more shrink-0 px-1 text-sm opacity-0 group-hover:opacity-100 ${menu?.id === entry.id ? "opacity-100" : ""}`}
              onClick={event=>actions.show(event,entry,session)}
            >
              ⋯
            </button>
        )}
      </div>
    );
  };

  const groupedEntries=(items:SidebarEntry[])=>{
    const pinned:SidebarEntry[]=[];
    const base:SidebarEntry[]=[];
    const sections=new Map<string,SidebarEntry[]>();
    for(const item of items){
      const mark=actions.marks[item.id];
      if(mark?.pinned)pinned.push(item);
      else if(!mark?.section)base.push(item);
      else {
        if(!sections.has(mark.section))sections.set(mark.section,[]);
        sections.get(mark.section)!.push(item);
      }
    }
    return <>{pinned.map(entryRow)}{base.map(entryRow)}
      {Array.from(sections,([name,children])=><details className="sc-group" key={name} open>
        <summary className="wb-section"><ChevronRight size={12}/><span className="truncate">{name}</span>{children.length}</summary>
        {children.map(entryRow)}
      </details>)}
    </>;
  };

  // 从工作区分组的「＋」建房：直接锁定该工作区，不再走全局 activeWorkspace、不让重选
  const createInWorkspace = (workspaceId: string) => onCreate({ presetWorkspaceId: workspaceId });

  /** 工作区分组；展开与选中互不影响（展开状态由 foldedGroups 单独持有）。 */
  const workspaceGroup = (group: { workspace: WorkspaceRecord; rooms: SidebarRoom[] }) => {
    const { workspace } = group;
    const folded = foldedGroups.includes(workspace.id);
    return (
      <section key={workspace.id} className={`pixel-project-group ${projectId === workspace.id ? "is-current" : ""}`}>
        <div className="pixel-project-heading group flex items-center gap-1 px-1 py-1.5">
          <button
            className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs font-bold"
            title={workspace.canonicalPath}
            onContextMenu={event => {
              event.preventDefault();
              event.stopPropagation();
              setMenu({kind:"workspace", id:workspace.id, x:event.clientX, y:event.clientY});
            }}
            aria-expanded={!folded}
            onClick={() => setFoldedGroups((current) => current.includes(workspace.id) ? current.filter((id) => id !== workspace.id) : [...current, workspace.id])}
          >
            <PixelIcon name="folder" size={18} />
            {!collapsed && (
              <>
                <span className="truncate">{workspace.label}</span>
                {group.rooms.length > 0 && <span className="text-[10px] font-normal text-neutral-400">{group.rooms.length}</span>}
              </>
            )}
          </button>
          {!collapsed && <button className="pixel-project-action" title={t("new_room")} aria-label={t("new_room")} onClick={() => createInWorkspace(workspace.id)}><PixelIcon name="plus" size={15} /></button>}
          {!collapsed && <button className="pixel-project-action" title={t("room_menu")} aria-label={t("room_menu")} onClick={(event) => { event.stopPropagation(); const rect = event.currentTarget.getBoundingClientRect(); setMenu({ kind: "workspace", id: workspace.id, x: rect.right - 176, y: rect.bottom + 4 }); }}>⋯</button>}
        </div>
        {!folded && (
          <div className="space-y-1 px-1 pb-2">
            {groupedEntries(group.rooms as SidebarEntry[])}
            {group.rooms.length === 0 && !collapsed && <p className="px-2 py-1 text-[10px] text-neutral-400">{t("project_empty")}</p>}
          </div>
        )}
      </section>
    );
  };

  return <>
      <aside
        data-navigation-sidebar="true"
        className={`pixel-room-sidebar flex shrink-0 flex-col p-3 ${collapsed ? "is-hidden" : ""}`}
        aria-hidden={collapsed}
        inert={collapsed ? true : undefined}
      >
        {!collapsed && <PanelResizeHandle edge="end" size={width} min={180} max={maxWidth} label={t("resize_sidebar")} onResize={onResize} onCommit={onCommit} />}
        <div className="pixel-sidebar-brand" data-tauri-drag-region>
          <img src="/icons/socrates.png" alt="" width={32} height={32} draggable={false} data-tauri-drag-region />
          <span data-tauri-drag-region>Socrates</span>
        </div>
        <ModeSegmented mode={mode} onChange={next=>{
          setSidebarError(null);
          if (next === "cowork") onStudio(work ? projectId : null);
          else onNavigateRoom();
          if (next !== mode) void setAppMode(next).catch(cause=>setSidebarError(String(cause)));
        }} labels={{chat:"Chat",cowork:"Work"}}/>
        {work && <div className="wb-destinations">
          <div className="wb-project">
            <Popover.Root open={projectMenuOpen} onOpenChange={setProjectMenuOpen}>
              <Popover.Trigger
                type="button"
                className="wb-project-trigger"
                aria-label={t("work_project")}
                title={currentWorkspace?.displayPath ?? t("work_choose_project")}
                onContextMenu={event => {
                  if (!currentWorkspace) return;
                  event.preventDefault();
                  event.stopPropagation();
                  setMenu({kind:"workspace",id:currentWorkspace.id,x:event.clientX,y:event.clientY});
                }}
              >
                <PixelIcon name="folder" size={16} />
                <span className="wb-project-trigger__label">{currentGroup?.workspace.label ?? t("work_choose_project")}</span>
                <ChevronDown size={14} />
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Positioner side="bottom" align="start" sideOffset={6} className="wb-popover-pos">
                  <Popover.Popup className="wb-popover" style={{ minWidth: 256 }}>
                    <div className="wb-popover__head">
                      <span className="wb-popover__title">{t("work_project")}</span>
                    </div>
                    {workspaces
                      .filter((item) => !item.archived || item.id === projectId)
                      .map((item) => {
                        const selected = item.id === projectId;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            className="wb-popover__item"
                            role="menuitemradio"
                            aria-checked={selected}
                            disabled={item.archived}
                            onClick={() => {
                              chooseProject(item.id);
                              setProjectMenuOpen(false);
                            }}
                          >
                            <span className="wb-popover__item-body">
                              <span className="wb-popover__item-label">{item.label}</span>
                              <span className="wb-popover__item-desc" style={{ wordBreak: "break-all" }}>
                                {item.displayPath}
                              </span>
                            </span>
                            {selected && <Check size={15} className="wb-popover__check" />}
                          </button>
                        );
                      })}
                    {workspaces.filter((item) => !item.archived).length === 0 && (
                      <div className="wb-popover__empty">{t("work_choose_project")}</div>
                    )}
                    <div className="wb-popover__sep" />
                    <button
                      type="button"
                      className="wb-popover__item"
                      onClick={() => {
                        setProjectMenuOpen(false);
                        void openProject().catch((error) => setSidebarError(String(error)));
                      }}
                    >
                      <span className="wb-popover__item-icon">
                        <FolderPlus size={15} />
                      </span>
                      <span className="wb-popover__item-body">
                        <span className="wb-popover__item-label">{t("work_open_project")}</span>
                      </span>
                    </button>
                  </Popover.Popup>
                </Popover.Positioner>
              </Popover.Portal>
            </Popover.Root>
            {currentGroup && <button type="button" className="wb-icon" title={t("room_menu")} aria-label={t("room_menu")}
              onClick={event=>{
                const rect=event.currentTarget.getBoundingClientRect();
                setMenu({kind:"workspace",id:currentGroup.workspace.id,x:rect.right-176,y:rect.bottom+4});
              }}>⋯</button>}
            <button type="button" className="wb-icon" title={t("work_open_project")} aria-label={t("work_open_project")}
              onClick={()=>void openProject().catch(error=>setSidebarError(String(error)))}><FolderPlus size={16}/></button>
          </div>
          <button className="wb-link" aria-current={surface==="studio" ? "page" : undefined} onClick={()=>chooseProject(projectId)}>
            <Box size={16}/> {t("work_studio")}
          </button>
          <button className="wb-link" aria-current={surface!=="studio" && surface!=="rooms" ? "page" : undefined} onClick={()=>onContext("tasks")}>
            <Layers size={16}/> {t("work_tools")}
          </button>
        </div>}
        {sidebarError && <div role="alert" className="wb-alert">
          <span>{t(sidebarError.replace(/^Error: /,""))}</span>
          <button className="wb-icon" aria-label={t("close")} onClick={()=>setSidebarError(null)}><X size={14}/></button>
        </div>}
        <div className="pixel-room-list flex-1 overflow-y-auto">
          {work && <div ref={sceneNavigation} className="wb-scene-navigation" />}
          <div className="wb-section">
            {work ? <button type="button" className="wb-room-toggle" aria-expanded={roomsVisible}
              onClick={()=>{ setShowNative(!roomsVisible); setSearching(false); setQuery(""); }}>
              {t("native_room_list")}
              {roomsVisible ? <ChevronDown size={13}/> : <ChevronRight size={13}/>}
            </button> : <span>{t("work_rooms")}</span>}
            {work && <button className="wb-icon" aria-label={t("sidebar_search_placeholder")} title={t("sidebar_search_placeholder")}
              aria-expanded={searching} onClick={()=>{setSearching(!searching);setQuery("");}}><Search size={15}/></button>}
            <button className="wb-icon" title={t("new_room")} aria-label={t("new_room")}
              onClick={() => {if(work)setShowNative(true);onCreate({presetWorkspaceId: work ? projectId : null});}}>
              <PixelIcon name="plus" size={16} />
            </button>
          </div>
          {(!work || searching) && (
            <input type="search" className="pixel-input wb-search w-full px-2 py-1.5 text-xs"
              placeholder={t("sidebar_search_placeholder")} aria-label={t("sidebar_search_placeholder")}
              value={query} onChange={(event)=>setQuery(event.target.value)} />
          )}
          {roomsVisible && (query.trim() ? (
            searchHits.length === 0 ? (
              <p className="px-2 py-1 text-[10px] text-neutral-400">{t("sidebar_search_empty")}</p>
            ) : (
              <div className="space-y-1 px-1">
                {searchHits.map((hit) =>
                  hit.kind === "room" ? (
                    entryRow(hit.room as SidebarEntry)
                  ) : (
                    <button
                      key={`ws-${hit.workspaceId}`}
                      className="pixel-room-row flex w-full items-center gap-2 px-2 py-2 text-left text-sm"
                      onClick={() => void setActiveWorkspace(hit.workspaceId).then(()=>chooseProject(hit.workspaceId)).catch((error: unknown) => setSidebarError(error instanceof Error ? error.message : String(error)))}
                    >
                      <PixelIcon name="folder" size={18} />
                      <span className="truncate">{hit.label}</span>
                    </button>
                  ),
                )}
              </div>
            )
          ) : (
            <div className="space-y-2">
              {currentGroup && groupedEntries(currentGroup.rooms as SidebarEntry[])}
              {topLevelEntries.length > 0 && (
                <div className="space-y-1 px-1">
                  {groupedEntries(topLevelEntries)}
                </div>
              )}
              {projectGroups.filter(group=>group!==currentGroup && group.rooms.length>0).map((group) => workspaceGroup({
                ...group,
                workspace: workspaces.find((item) => item.id === group.workspace.id)!,
              }))}
              {topLevelEntries.length === 0 && !projectGroups.some(group=>group.rooms.length) && (
                <p className="px-2 py-1 text-[10px] text-neutral-400">{t("project_empty")}</p>
              )}
            </div>
          ))}
        </div>
        <div className="pixel-archive-dock">
          {!collapsed && showArchived && archivedRooms.length + archivedSessions.length + archivedWorkspaces.length > 0 && (
            <div className="pixel-archive-panel mb-2 max-h-56 space-y-1 overflow-y-auto p-2">
              {(entries.filter((entry) => entry.archived) as SidebarEntry[]).map(entryRow)}
              {/* 归档的工作区自己成一行（可能没有房间）——否则它只加计数却不显示 */}
              {archivedWorkspaces.map((workspace) => (
                <div
                  key={`ws-${workspace.id}`}
                  className="pixel-room-row group flex items-center gap-2 px-2 py-2 text-sm opacity-60"
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setMenu({ kind: "workspace", id: workspace.id, x: event.clientX, y: event.clientY });
                  }}
                >
                  <PixelIcon name="folder" size={18} />
                  <span className="min-w-0 flex-1 truncate font-medium">{workspace.label}</span>
                  <button
                    title={t("room_menu")}
                    className="pixel-room-more shrink-0 px-1 text-sm opacity-0 group-hover:opacity-100"
                    onClick={(event) => {
                      event.stopPropagation();
                      const rect = event.currentTarget.getBoundingClientRect();
                      setMenu({ kind: "workspace", id: workspace.id, x: rect.right - 176, y: rect.bottom + 4 });
                    }}
                  >
                    ⋯
                  </button>
                </div>
              ))}
            </div>
          )}
          <button
            className="pixel-archive-button flex w-full items-center gap-2 px-3 py-2 text-left text-xs"
            onClick={() => setShowArchived((v) => !v)}
            title={t("archived_section", { n: archivedRooms.length + archivedSessions.length + archivedWorkspaces.length })}
          >
            <PixelIcon name="archive" size={20} />
            {!collapsed && (
              <>
                <span className="min-w-0 flex-1">{t("archived_section", { n: archivedRooms.length + archivedSessions.length + archivedWorkspaces.length })}</span>
                <span>{showArchived ? "▾" : "▸"}</span>
              </>
            )}
          </button>
          <button className="pixel-archive-button flex w-full items-center gap-2 px-3 py-2 text-left text-xs" title={t("agents_title")} onClick={()=>onOpenSettings("bots")}><PixelIcon name="robot" size={20}/>{!collapsed && <span>{t("agents_title")}</span>}</button>
          {/* Settings 固定在左下角；打开的是 overlay，不改变当前房间导航状态 */}
          <button
            className="pixel-archive-button flex w-full items-center gap-2 px-3 py-2 text-left text-xs"
            onClick={()=>onOpenSettings()}
            title={`${t("settings_title")} (⌘,)`}
          >
            <PixelIcon name="gear" size={20} />
            {!collapsed && <span className="min-w-0 flex-1">{t("settings_title")}</span>}
          </button>
        </div>
      </aside>
      {actions.dialogs}
      {renameTarget && <RenameDialog target={renameTarget} onClose={() => setRenameTarget(null)} />}
      {menu && <SidebarEntityMenu menu={menu} onClose={() => setMenu(null)} onRename={setRenameTarget} onCollab={onCollab} onError={setSidebarError} />}
  </>;
});
