import { useRef, useState, type KeyboardEvent } from 'react';
import type { CommandDescriptor } from '../domain/commands';
import type { DiagnosticExportGateway } from '../domain/persistence-gateway';
import { TaskSurface } from './TaskSurface';
interface ApplicationMenuProps {
  active?: boolean;
  commands: CommandDescriptor[];
  canOpen: boolean;
  onOpen: () => void;
  onInvoke: (command: CommandDescriptor, opener: HTMLButtonElement) => void;
  onPreferences: (opener: HTMLButtonElement) => void;
  onDiagnostics: (opener: HTMLButtonElement) => void;
  onHelp?: (opener: HTMLButtonElement) => void;
  onAbout?: (opener: HTMLButtonElement) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  toolsOpen?: boolean;
  onToolsOpenChange?: (open: boolean) => void;
  viewport?: DiagnosticExportGateway['viewport'];
  condensed?: boolean;
}
export function ApplicationMenu({
  active = true,
  commands,
  canOpen,
  onOpen,
  onInvoke,
  onPreferences,
  onDiagnostics,
  onHelp,
  onAbout,
  open: controlled,
  onOpenChange,
  toolsOpen: controlledTools,
  onToolsOpenChange,
  viewport,
  condensed = false,
}: ApplicationMenuProps) {
  const [local, setLocal] = useState(false),
    [localTools, setLocalTools] = useState(false);
  const open = controlled ?? local,
    toolsOpen = controlledTools ?? localTools;
  const trigger = useRef<HTMLButtonElement>(null),
    tools = useRef<HTMLButtonElement>(null);
  const setOpen = (value: boolean) => {
    setLocal(value);
    onOpenChange?.(value);
  };
  const setTools = (value: boolean) => {
    setLocalTools(value);
    onToolsOpenChange?.(value);
  };
  const invoke = (action: (opener: HTMLButtonElement) => void) => {
    setOpen(false);
    if (trigger.current) action(trigger.current);
  };
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const items = [
      ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
        'button:not(:disabled)',
      ),
    ];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : (index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) %
            items.length;
    event.preventDefault();
    items[next]?.focus();
  };
  const primary =
    commands.find((c) => c.role === 'primary') ??
    commands.find((c) => c.id === 'search');
  const mode = commands.find((command) => command.id === 'edit');
  const toolButtons = (
    <>
      {primary && !condensed && (
        <button
          type="button"
          className="document-primary-action"
          disabled={!active || !primary.enabled}
          title={primary.reason}
          onClick={(event) => onInvoke(primary, event.currentTarget)}
        >
          {primary.label}
        </button>
      )}
      {mode && (
        <button
          type="button"
          className="document-mode-action"
          data-markdown-mode-toggle=""
          aria-label={
            mode.label === 'Read'
              ? 'Read rendered document'
              : mode.label === 'Edit'
                ? 'Edit document source'
                : 'View document source'
          }
          title={mode.label + ' (' + mode.shortcut + ')'}
          aria-keyshortcuts={mode.shortcut === 'Cmd+E' ? 'Meta+E' : 'Control+E'}
          disabled={!active || !mode.enabled}
          onClick={(event) => onInvoke(mode, event.currentTarget)}
        >
          <span>
            {condensed && mode.label === 'View source' ? 'Source' : mode.label}
          </span>
          <svg
            aria-hidden="true"
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          >
            <path
              d={
                mode.label === 'Read'
                  ? 'M12 6Q7 3 2 5V19Q7 17 12 20Q17 17 22 19V5Q17 3 12 6V20'
                  : mode.label === 'Edit'
                    ? 'M4 16L17 3L21 7L8 20L3 21ZM14 6L18 10'
                    : 'M8 6L2 12L8 18M16 6L22 12L16 18M14 3L10 21'
              }
            />
          </svg>
        </button>
      )}
      <button
        ref={tools}
        className="document-tools-trigger"
        type="button"
        aria-label="Document tools"
        title="Document tools"
        aria-haspopup="menu"
        aria-expanded={toolsOpen}
        disabled={!active || !commands.length}
        onClick={() => setTools(!toolsOpen)}
      >
        <span>Tools</span>
        <svg
          aria-hidden="true"
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="currentColor"
        >
          <circle cx="5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
        </svg>
      </button>
    </>
  );
  return (
    <div
      className="application-menu-shell application-toolbar"
      data-mode-action={mode ? 'true' : undefined}
      data-menu-active={active ? 'true' : 'false'}
      data-menu-open={open ? 'true' : 'false'}
    >
      <button
        ref={trigger}
        className="application-menu-trigger"
        type="button"
        aria-label="Menu"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-hidden={!active}
        disabled={!active}
        tabIndex={active ? 0 : -1}
        onClick={() => setOpen(!open)}
      >
        <span className="application-menu-glyph" aria-hidden="true">
          ☰
        </span>
      </button>
      {toolButtons}
      <TaskSurface
        open={open && active}
        onOpenChange={setOpen}
        title="Application menu"
        opener={trigger.current}
        viewport={viewport}
      >
        <div
          className="application-menu"
          role="menu"
          aria-label="Glitchpad menu"
          onKeyDown={keys}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => invoke(onPreferences)}
          >
            Preferences
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => invoke(onDiagnostics)}
          >
            Diagnostics
          </button>
          {onHelp && (
            <button
              type="button"
              role="menuitem"
              onClick={() => invoke(onHelp)}
            >
              Help and support
            </button>
          )}
          {onAbout && (
            <button
              type="button"
              role="menuitem"
              onClick={() => invoke(onAbout)}
            >
              About Glitchpad
            </button>
          )}
        </div>
      </TaskSurface>
      <TaskSurface
        open={toolsOpen && active}
        onOpenChange={setTools}
        title="Document tools"
        opener={tools.current}
        viewport={viewport}
      >
        <div
          className="application-menu document-tools-menu"
          role="menu"
          aria-label="Document tools"
          onKeyDown={keys}
        >
          {canOpen && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setTools(false);
                onOpen();
              }}
            >
              Open file
            </button>
          )}
          {commands.map((command) => (
            <button
              type="button"
              role="menuitem"
              key={command.id}
              disabled={!command.enabled}
              title={command.reason}
              aria-keyshortcuts={command.shortcut
                ?.replace('Cmd', 'Meta')
                .replaceAll('Ctrl', 'Control')}
              onClick={() => {
                setTools(false);
                if (tools.current) onInvoke(command, tools.current);
              }}
            >
              <span>{command.label}</span>
              {command.shortcut && (
                <kbd aria-hidden="true">{command.shortcut}</kbd>
              )}
            </button>
          ))}
        </div>
      </TaskSurface>
    </div>
  );
}
