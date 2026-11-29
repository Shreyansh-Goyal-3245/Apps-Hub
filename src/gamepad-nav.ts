interface GamepadButtonMap {
  A: number;
  B: number;
  X: number;
  Y: number;
  LB: number;
  RB: number;
  LT: number;
  RT: number;
  View: number;
  Menu: number;
  LeftStick: number;
  RightStick: number;
  DPadUp: number;
  DPadDown: number;
  DPadLeft: number;
  DPadRight: number;
}

interface GamepadAxisMap {
  LeftStickX: number;
  LeftStickY: number;
  RightStickX: number;
  RightStickY: number;
  LT: number;
  RT: number;
}

interface GamepadProfile {
  name: string;
  buttons: GamepadButtonMap;
  axes: GamepadAxisMap;
  deadzone: number;
}

const XBOX_PROFILE: GamepadProfile = {
  name: 'Xbox',
  buttons: {
    A: 0,
    B: 1,
    X: 2,
    Y: 3,
    LB: 4,
    RB: 5,
    LT: 6,
    RT: 7,
    View: 8,
    Menu: 9,
    LeftStick: 10,
    RightStick: 11,
    DPadUp: 12,
    DPadDown: 13,
    DPadLeft: 14,
    DPadRight: 15,
  },
  axes: {
    LeftStickX: 0,
    LeftStickY: 1,
    RightStickX: 2,
    RightStickY: 3,
    LT: 4,
    RT: 5,
  },
  deadzone: 0.18,
};

const PLAYSTATION_PROFILE: GamepadProfile = {
  name: 'PlayStation',
  buttons: {
    A: 1,
    B: 0,
    X: 3,
    Y: 2,
    LB: 4,
    RB: 5,
    LT: 6,
    RT: 7,
    View: 8,
    Menu: 9,
    LeftStick: 10,
    RightStick: 11,
    DPadUp: 12,
    DPadDown: 13,
    DPadLeft: 14,
    DPadRight: 15,
  },
  axes: {
    LeftStickX: 0,
    LeftStickY: 1,
    RightStickX: 2,
    RightStickY: 3,
    LT: 4,
    RT: 5,
  },
  deadzone: 0.18,
};

const PROFILES = new Map<string, GamepadProfile>([
  ['xbox', XBOX_PROFILE],
  ['playstation', PLAYSTATION_PROFILE],
]);

interface FocusableElement {
  element: HTMLElement;
  rect: DOMRect;
  centerX: number;
  centerY: number;
}

interface GamepadState {
  connected: boolean;
  gamepad: Gamepad | null;
  profile: GamepadProfile;
  focusedElement: HTMLElement | null;
  previousFocus: HTMLElement | null;
  isInputFocused: boolean;
  repeatTimer: number | null;
  lastDirection: { x: number; y: number } | null;
  repeatDelay: number;
  controllerIndex: number | null;
}

const SELECTORS = {
  interactive: [
    'button:not([disabled]):not([hidden])',
    'a[href]:not([hidden])',
    'input:not([disabled]):not([hidden]):not([type="hidden"])',
    'textarea:not([disabled]):not([hidden])',
    'select:not([disabled]):not([hidden])',
    '[role="button"]:not([disabled]):not([hidden])',
    '[role="tab"]:not([disabled]):not([hidden])',
    '[role="menuitem"]:not([disabled]):not([hidden])',
    '[tabindex]:not([tabindex="-1"]):not([disabled]):not([hidden])',
    '.app-card:not([hidden])',
    '.auth-tab:not([hidden])',
    '.add-app-tab:not([hidden])',
    '.online-apps-tab:not([hidden])',
    '.calc-mode-btn:not([hidden])',
    '.theme-choice-btn:not([hidden])',
    '.shortcut-pill:not([hidden])',
    '.user-dropdown-item:not([hidden])',
    '.friend-row:not([hidden])',
    '.wa-icon-btn:not([hidden])',
    '.med-preset-btn:not([hidden])',
    '.med-chip:not([hidden])',
    '.stock-qa-row button:not([hidden])',
    '.stocks-search-row button:not([hidden])',
    '.agent-chip:not([hidden])',
    '.agent-send-btn:not([hidden])',
    '.icon-choice-btn:not([hidden])',
    '.preset-chip:not([hidden])',
    '.custom-app-action-btn:not([hidden])',
    '.note-select:not([hidden])',
    '.calc-btn:not([hidden])',
    '.graph-chip:not([hidden])',
    '.graph-ctrl-btn:not([hidden])',
    '.backup-btn:not([hidden])',
    '.account-item-row:not([hidden])',
    '.avatar-actions button:not([hidden])',
    '.avatar-presets-grid .preset-chip:not([hidden])',
    '.ai-provider-card:not([hidden])',
    '.provider-option-btn:not([hidden])',
    '.oapp-storage-option:not([hidden])',
    '.oapp-reason-chip:not([hidden])',
    '.oapp-preset-chip:not([hidden])',
    '.med-mood-chip:not([hidden])',
    '.breath-custom-grid input:not([hidden])',
    '.settings-perm-row:not([hidden])',
    '.theme-choice-btn:not([hidden])',
    '.acc-type-pill:not([hidden])',
    '.med-segmented .med-chip:not([hidden])',
    '.med-timer-selects select:not([hidden])',
    '#cornerTrigger:not([hidden])',
    '#floatingBackButton:not([hidden])',
    '#brandHomeBtn:not([hidden])',
    '#userMenuBtn:not([hidden])',
    '#topbarAiKeysBtn:not([hidden])',
    '#topbarAdminBadge:not([hidden])',
    '.wa-add-plus-btn:not([hidden])',
    '.wa-contact-menu button:not([hidden])',
    '.wa-send-btn:not([hidden])',
    '.med-header-audio-btn:not([hidden])',
    '.med-controls-row .add-button:not([hidden])',
    '.stocks-search-row input:not([hidden])',
    '.online-apps-search-input:not([hidden])',
    '#onlineAppsSearchInput:not([hidden])',
    '#adminDirectorySearchInput:not([hidden])',
    '.admin-directory-search-wrap input:not([hidden])',
  ].join(', '),
  
  modal: [
    '.modal-overlay:not([hidden])',
    '.ai-keys-modal-overlay.open',
    '.user-dropdown:not([hidden])',
    '.wa-add-drawer:not([hidden])',
    '.wa-contact-menu:not([hidden])',
    '.messages-gate-wrap:not([hidden])',
    '#onlineAppsGateWrap:not([hidden])',
    '.modal-card:not([hidden])',
    '.ai-keys-modal-box:not([hidden])',
    '#unlockAppModal .modal-card:not([hidden])',
  ].join(', '),
  
  searchInput: 'input[type="search"], input[type="text"][placeholder*="search" i], input[type="text"][placeholder*="Search" i], .wa-search-input-wrap input, #adminDirectorySearchInput, #onlineAppsSearchInput',
  
  tabContainer: [
    '.auth-tabs',
    '.add-app-tabs',
    '.online-apps-tabs',
    '.calc-mode-switch',
    '.theme-choice-grid',
    '.provider-selector-grid',
    '.oapp-review-subtabs',
    '.med-segmented',
    '.online-apps-tabs',
  ].join(', '),
  
  appGrid: '.apps',
  
  scrollableContainers: [
    'main',
    '.calc-body',
    '.graph-wrap',
    '.notes-body-fullscreen',
    '.notes-sidebar-fullscreen',
    '.notes-editor-fullscreen',
    '.agent-fullscreen',
    '.agent-chat-wrap',
    '.agent-messages',
    '.meditation-grid',
    '.stocks-container',
    '.online-apps-body',
    '.online-apps-grid',
    '.account-content-grid',
    '.admin-roster-grid',
    '.wa-messages-scroll',
    '.messages-sidebar-scroll',
    '.chat-messages-scroll',
    '.agent-chats-list',
    '.med-history-list',
    '.oapp-report-list',
    '.oapp-appeal-list',
  ].join(', '),
};

const REPEAT_DELAY_MS = 180;
const INITIAL_DELAY_MS = 250;

class GamepadNavigator {
  private state: GamepadState;
  private animationFrame: number | null = null;
  private hudElement: HTMLElement | null = null;
  private focusIndicator: HTMLElement | null = null;
  private isControllerMode = false;
  private mouseMoveTimeout: number | null = null;
  private boundHandleMouseMove: () => void;
  private boundHandleGamepadConnect: (e: GamepadEvent) => void;
  private boundHandleGamepadDisconnect: (e: GamepadEvent) => void;

  constructor(private profileName: string = 'xbox') {
    this.boundHandleMouseMove = this.handleMouseMove.bind(this);
    this.boundHandleGamepadConnect = this.handleGamepadConnect.bind(this);
    this.boundHandleGamepadDisconnect = this.handleGamepadDisconnect.bind(this);

    this.state = {
      connected: false,
      gamepad: null,
      profile: PROFILES.get(profileName) || XBOX_PROFILE,
      focusedElement: null,
      previousFocus: null,
      isInputFocused: false,
      repeatTimer: null,
      lastDirection: null,
      repeatDelay: INITIAL_DELAY_MS,
      controllerIndex: null,
    };
  }

  init(): void {
    this.detectExistingGamepads();
    window.addEventListener('gamepadconnected', this.boundHandleGamepadConnect);
    window.addEventListener('gamepaddisconnected', this.boundHandleGamepadDisconnect);
    document.addEventListener('mousemove', this.boundHandleMouseMove, { passive: true });
    document.addEventListener('touchstart', this.boundHandleMouseMove, { passive: true });
    this.createFocusIndicator();
    this.createHUD();
  }

  destroy(): void {
    window.removeEventListener('gamepadconnected', this.boundHandleGamepadConnect);
    window.removeEventListener('gamepaddisconnected', this.boundHandleGamepadDisconnect);
    document.removeEventListener('mousemove', this.boundHandleMouseMove);
    document.removeEventListener('touchstart', this.boundHandleMouseMove);
    this.stopPolling();
    this.removeFocusIndicator();
    this.removeHUD();
  }

  private detectExistingGamepads(): void {
    const gamepads = navigator.getGamepads();
    for (let i = 0; i < gamepads.length; i++) {
      if (gamepads[i]) {
        this.handleGamepadConnect({ gamepad: gamepads[i] } as GamepadEvent);
        break;
      }
    }
  }

  private handleGamepadConnect(event: GamepadEvent): void {
    if (this.state.connected) return;
    
    const gamepad = event.gamepad;
    this.state.gamepad = gamepad;
    this.state.connected = true;
    this.state.controllerIndex = gamepad.index;
    
    this.detectProfile(gamepad);
    this.showHUD(`Controller Connected • Left Stick Move • A Open • B Back`);
    this.startPolling();
    this.enterControllerMode();
  }

  private handleGamepadDisconnect(event: GamepadEvent): void {
    if (event.gamepad.index !== this.state.controllerIndex) return;
    
    this.state.connected = false;
    this.state.gamepad = null;
    this.state.controllerIndex = null;
    this.stopPolling();
    this.hideHUD();
    this.exitControllerMode();
    this.clearFocus();
  }

  private detectProfile(gamepad: Gamepad): void {
    const id = gamepad.id.toLowerCase();
    if (id.includes('playstation') || id.includes('ps4') || id.includes('ps5') || id.includes('dualsense') || id.includes('dualshock')) {
      this.state.profile = PROFILES.get('playstation') || XBOX_PROFILE;
    } else {
      this.state.profile = PROFILES.get('xbox') || XBOX_PROFILE;
    }
  }

  private startPolling(): void {
    if (this.animationFrame) return;
    const poll = (): void => {
      if (!this.state.connected || !this.state.gamepad) {
        this.animationFrame = null;
        return;
      }
      const gamepad = navigator.getGamepads()[this.state.controllerIndex!];
      if (gamepad) {
        this.state.gamepad = gamepad;
        this.processInput(gamepad);
      }
      this.animationFrame = requestAnimationFrame(poll);
    };
    this.animationFrame = requestAnimationFrame(poll);
  }

  private stopPolling(): void {
    if (this.animationFrame) {
      cancelAnimationFrame(this.animationFrame);
      this.animationFrame = null;
    }
    if (this.state.repeatTimer) {
      clearTimeout(this.state.repeatTimer);
      this.state.repeatTimer = null;
    }
  }

  private processInput(gamepad: Gamepad): void {
    this.handleButtons(gamepad);
    this.handleAxes(gamepad);
  }

  private handleButtons(gamepad: Gamepad): void {
    const { buttons } = this.state.profile;
    
    if (this.isButtonPressed(gamepad, buttons.A)) {
      this.handleAButton();
    }
    
    if (this.isButtonPressed(gamepad, buttons.B)) {
      this.handleBButton();
    }
    
    if (this.isButtonPressed(gamepad, buttons.LB)) {
      this.handleTabSwitch(-1);
    }
    
    if (this.isButtonPressed(gamepad, buttons.RB)) {
      this.handleTabSwitch(1);
    }
    
    if (this.isButtonPressed(gamepad, buttons.View) || this.isButtonPressed(gamepad, buttons.Menu)) {
      this.handleViewMenuButton();
    }
    
    const dpadUp = this.isButtonPressed(gamepad, buttons.DPadUp);
    const dpadDown = this.isButtonPressed(gamepad, buttons.DPadDown);
    const dpadLeft = this.isButtonPressed(gamepad, buttons.DPadLeft);
    const dpadRight = this.isButtonPressed(gamepad, buttons.DPadRight);
    
    if (dpadUp || dpadDown || dpadLeft || dpadRight) {
      const x = (dpadRight ? 1 : 0) - (dpadLeft ? 1 : 0);
      const y = (dpadDown ? 1 : 0) - (dpadUp ? 1 : 0);
      this.handleDirection(x, y, true);
    }
  }

  private handleAxes(gamepad: Gamepad): void {
    const { axes } = this.state.profile;
    const deadzone = this.state.profile.deadzone;
    
    const leftX = gamepad.axes[axes.LeftStickX] || 0;
    const leftY = gamepad.axes[axes.LeftStickY] || 0;
    
    if (Math.abs(leftX) > deadzone || Math.abs(leftY) > deadzone) {
      const x = Math.abs(leftX) > deadzone ? (leftX > 0 ? 1 : -1) : 0;
      const y = Math.abs(leftY) > deadzone ? (leftY > 0 ? 1 : -1) : 0;
      this.handleDirection(x, y, false);
    } else {
      this.resetRepeat();
    }
    
    const rightY = gamepad.axes[axes.RightStickY] || 0;
    if (Math.abs(rightY) > deadzone) {
      this.handleScroll(rightY > 0 ? 1 : -1);
    }
    
    const lt = gamepad.axes[axes.LT] || 0;
    const rt = gamepad.axes[axes.RT] || 0;
    if (lt > deadzone || rt > deadzone) {
      this.handleScroll(rt > lt ? -1 : 1);
    }
  }

  private isButtonPressed(gamepad: Gamepad, buttonIndex: number): boolean {
    const button = gamepad.buttons[buttonIndex];
    return button && button.pressed;
  }

  private handleDirection(x: number, y: number, isDPad: boolean): void {
    const now = Date.now();
    const isNewDirection = !this.state.lastDirection || 
      this.state.lastDirection.x !== x || 
      this.state.lastDirection.y !== y;
    
    if (isNewDirection) {
      this.state.lastDirection = { x, y };
      this.state.repeatDelay = INITIAL_DELAY_MS;
      this.moveFocus(x, y);
      if (!isDPad) {
        this.scheduleRepeat(x, y);
      }
    } else if (!isDPad && this.state.repeatTimer) {
      this.scheduleRepeat(x, y);
    }
  }

  private scheduleRepeat(x: number, y: number): void {
    if (this.state.repeatTimer) {
      clearTimeout(this.state.repeatTimer);
    }
    this.state.repeatTimer = window.setTimeout(() => {
      this.moveFocus(x, y);
      this.state.repeatDelay = REPEAT_DELAY_MS;
      this.scheduleRepeat(x, y);
    }, this.state.repeatDelay);
  }

  private resetRepeat(): void {
    this.state.lastDirection = null;
    if (this.state.repeatTimer) {
      clearTimeout(this.state.repeatTimer);
      this.state.repeatTimer = null;
    }
  }

  private getFocusableElements(): FocusableElement[] {
    const modal = this.getActiveModal();
    const container = modal || document.body;
    
    const elements = container.querySelectorAll<HTMLElement>(SELECTORS.interactive);
    const focusable: FocusableElement[] = [];
    
    elements.forEach((el) => {
      if (this.isVisible(el) && !this.isInHiddenModal(el)) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          focusable.push({
            element: el,
            rect,
            centerX: rect.left + rect.width / 2,
            centerY: rect.top + rect.height / 2,
          });
        }
      }
    });
    
    return focusable;
  }

  private getActiveModal(): HTMLElement | null {
    const modals = document.querySelectorAll<HTMLElement>(SELECTORS.modal);
    for (const modal of modals) {
      if (this.isVisible(modal)) {
        return modal;
      }
    }
    return null;
  }

  private isInHiddenModal(element: HTMLElement): boolean {
    const modal = element.closest(SELECTORS.modal) as HTMLElement | null;
    return !!modal && !this.isVisible(modal);
  }

  private isVisible(element: HTMLElement): boolean {
    const style = window.getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  private moveFocus(x: number, y: number): void {
    const focusables = this.getFocusableElements();
    if (focusables.length === 0) return;
    
    const current = this.state.focusedElement;
    let best: FocusableElement | null = null;
    let bestScore = Infinity;
    
    const currentRect = current ? current.getBoundingClientRect() : null;
    const currentCenterX = currentRect ? currentRect.left + currentRect.width / 2 : window.innerWidth / 2;
    const currentCenterY = currentRect ? currentRect.top + currentRect.height / 2 : window.innerHeight / 2;
    
    for (const item of focusables) {
      if (item.element === current) continue;
      
      let dx = item.centerX - currentCenterX;
      let dy = item.centerY - currentCenterY;
      
      if (x > 0 && dx <= 0) continue;
      if (x < 0 && dx >= 0) continue;
      if (y > 0 && dy <= 0) continue;
      if (y < 0 && dy >= 0) continue;
      
      dx = Math.abs(dx);
      dy = Math.abs(dy);
      
      const primary = x !== 0 ? dx : dy;
      const secondary = x !== 0 ? dy : dx;
      
      const score = primary * 2 + secondary;
      
      if (score < bestScore) {
        bestScore = score;
        best = item;
      }
    }
    
    if (best) {
      this.setFocus(best.element);
    } else if (!current) {
      this.setFocus(focusables[0].element);
    }
  }

  private setFocus(element: HTMLElement): void {
    if (this.state.focusedElement === element) return;
    
    this.state.previousFocus = this.state.focusedElement;
    this.state.focusedElement = element;
    
    element.focus({ preventScroll: false });
    this.updateFocusIndicator(element);
    this.scrollIntoView(element);
    
    this.checkInputFocus(element);
  }

  private checkInputFocus(element: HTMLElement): void {
    const isInput = element.matches('input, textarea, select, [contenteditable="true"]');
    this.state.isInputFocused = isInput;
    
    if (isInput && element instanceof HTMLInputElement) {
      element.setAttribute('data-gamepad-focus', 'true');
    }
    if (this.state.previousFocus && this.state.previousFocus instanceof HTMLInputElement) {
      this.state.previousFocus.removeAttribute('data-gamepad-focus');
    }
  }

  private scrollIntoView(element: HTMLElement): void {
    element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    
    const containers = document.querySelectorAll<HTMLElement>(SELECTORS.scrollableContainers);
    containers.forEach((container) => {
      if (container.contains(element)) {
        container.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      }
    });
  }

  private handleAButton(): void {
    const el = this.state.focusedElement;
    if (!el) return;
    
    if (this.state.isInputFocused) {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        el.focus();
      }
      return;
    }
    
    if (el.tagName === 'BUTTON' || el.tagName === 'A' || el.getAttribute('role') === 'button' || el.getAttribute('role') === 'tab') {
      el.click();
    } else if (el.classList.contains('app-card')) {
      el.click();
    } else if (el instanceof HTMLInputElement && el.type === 'checkbox') {
      el.checked = !el.checked;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (el instanceof HTMLSelectElement) {
      el.focus();
      el.showPicker?.();
    } else {
      el.click();
    }
  }

  private handleBButton(): void {
    const modal = this.getActiveModal();
    if (modal) {
      const closeBtn = modal.querySelector<HTMLButtonElement>('[data-close], .modal-actions button:last-child, .user-dropdown-item.danger, button[aria-label*="close" i], button[aria-label*="dismiss" i]');
      if (closeBtn) {
        closeBtn.click();
      } else if (modal.classList.contains('user-dropdown')) {
        const toggle = document.getElementById('userMenuBtn') as HTMLButtonElement;
        if (toggle) {
          toggle.click();
        }
      } else if (modal.classList.contains('wa-add-drawer')) {
        const plusBtn = document.querySelector('.wa-add-plus-btn') as HTMLButtonElement;
        if (plusBtn) plusBtn.click();
      } else {
        modal.setAttribute('hidden', '');
      }
      this.restorePreviousFocus();
      return;
    }
    
    const activeTabContainer = this.getActiveTabContainer();
    if (activeTabContainer) {
      const defaultTab = activeTabContainer.querySelector('[role="tab"][aria-selected="true"], .active[role="tab"], .add-app-tab.active, .online-apps-tab.active, .calc-mode-btn.active, .theme-choice-btn.selected') as HTMLElement;
      if (defaultTab && defaultTab !== this.state.focusedElement) {
        this.setFocus(defaultTab);
        return;
      }
    }
    
    if (window.history.length > 1) {
      window.history.back();
    }
  }

  private getActiveTabContainer(): HTMLElement | null {
    const containers = document.querySelectorAll<HTMLElement>(SELECTORS.tabContainer);
    for (const container of containers) {
      if (this.isVisible(container)) {
        return container;
      }
    }
    return null;
  }

  private handleTabSwitch(direction: number): void {
    const container = this.getActiveTabContainer();
    if (!container) return;
    
    const tabs = container.querySelectorAll<HTMLElement>('[role="tab"], .add-app-tab, .online-apps-tab, .calc-mode-btn, .theme-choice-btn, .provider-option-btn');
    if (tabs.length === 0) return;
    
    let currentIndex = -1;
    tabs.forEach((tab, i) => {
      if (tab.classList.contains('active') || tab.getAttribute('aria-selected') === 'true') {
        currentIndex = i;
      }
    });
    
    if (currentIndex === -1) currentIndex = 0;
    
    let nextIndex = currentIndex + direction;
    if (nextIndex >= tabs.length) nextIndex = 0;
    if (nextIndex < 0) nextIndex = tabs.length - 1;
    
    const nextTab = tabs[nextIndex];
    nextTab.click();
    
    setTimeout(() => {
      const appGrid = document.querySelector<HTMLElement>(SELECTORS.appGrid);
      if (appGrid) {
        const firstCard = appGrid.querySelector<HTMLElement>('.app-card:not([hidden])');
        if (firstCard) this.setFocus(firstCard);
      }
    }, 50);
  }

  private handleViewMenuButton(): void {
    const searchInput = document.querySelector<HTMLInputElement>(SELECTORS.searchInput);
    if (searchInput && this.isVisible(searchInput)) {
      this.setFocus(searchInput);
      return;
    }
    
    const topbar = document.querySelector<HTMLElement>('.topbar');
    if (topbar) {
      const firstInteractive = topbar.querySelector<HTMLElement>(SELECTORS.interactive);
      if (firstInteractive) {
        this.setFocus(firstInteractive);
      }
    }
  }

  private handleScroll(direction: number): void {
    const containers = document.querySelectorAll<HTMLElement>(SELECTORS.scrollableContainers);
    for (const container of containers) {
      if (this.isVisible(container) && container.scrollHeight > container.clientHeight) {
        container.scrollBy({ top: direction * 120, behavior: 'smooth' });
        break;
      }
    }
  }

  private restorePreviousFocus(): void {
    if (this.state.previousFocus && this.isVisible(this.state.previousFocus)) {
      this.setFocus(this.state.previousFocus);
    } else {
      const focusables = this.getFocusableElements();
      if (focusables.length > 0) {
        this.setFocus(focusables[0].element);
      }
    }
  }

  private enterControllerMode(): void {
    this.isControllerMode = true;
    document.body.classList.add('gamepad-mode');
    this.showFocusIndicator();
  }

  private exitControllerMode(): void {
    this.isControllerMode = false;
    document.body.classList.remove('gamepad-mode');
    this.hideFocusIndicator();
    this.clearFocus();
  }

  private createFocusIndicator(): void {
    this.focusIndicator = document.createElement('div');
    this.focusIndicator.id = 'gamepad-focus-indicator';
    this.focusIndicator.style.cssText = `
      position: fixed;
      pointer-events: none;
      z-index: 2147483647;
      border: 3px solid var(--accent, #5267df);
      border-radius: 10px;
      box-shadow: 0 0 0 2px var(--surface, #fff), 0 0 20px 4px var(--accent, #5267df);
      transition: all 0.15s cubic-bezier(0.16, 1, 0.3, 1);
      opacity: 0;
      transform: scale(0.95);
    `;
    document.body.appendChild(this.focusIndicator);
  }

  private removeFocusIndicator(): void {
    this.focusIndicator?.remove();
    this.focusIndicator = null;
  }

  private updateFocusIndicator(element: HTMLElement): void {
    if (!this.focusIndicator) return;
    const rect = element.getBoundingClientRect();
    this.focusIndicator.style.left = `${rect.left - 4}px`;
    this.focusIndicator.style.top = `${rect.top - 4}px`;
    this.focusIndicator.style.width = `${rect.width + 8}px`;
    this.focusIndicator.style.height = `${rect.height + 8}px`;
    this.showFocusIndicator();
  }

  private showFocusIndicator(): void {
    if (this.focusIndicator) {
      this.focusIndicator.style.opacity = '1';
      this.focusIndicator.style.transform = 'scale(1)';
    }
  }

  private hideFocusIndicator(): void {
    if (this.focusIndicator) {
      this.focusIndicator.style.opacity = '0';
      this.focusIndicator.style.transform = 'scale(0.95)';
    }
  }

  private clearFocus(): void {
    this.state.focusedElement = null;
    this.state.previousFocus = null;
    this.hideFocusIndicator();
  }

  private createHUD(): void {
    this.hudElement = document.createElement('div');
    this.hudElement.id = 'gamepad-hud';
    this.hudElement.style.cssText = `
      position: fixed;
      bottom: 20px;
      right: 20px;
      z-index: 2147483646;
      background: var(--surface, #fff);
      border: 1px solid var(--border, #e3e7ef);
      border-radius: 999px;
      padding: 10px 16px;
      font-size: 13px;
      font-weight: 600;
      color: var(--text, #1b2030);
      box-shadow: 0 8px 24px rgba(0,0,0,0.15);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      opacity: 0;
      transform: translateY(20px) scale(0.95);
      transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
      display: flex;
      align-items: center;
      gap: 10px;
      max-width: 380px;
    `;
    this.hudElement.innerHTML = `
      <span id="gamepad-hud-text"></span>
      <button id="gamepad-hud-dismiss" style="
        background: transparent;
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 4px 10px;
        font-size: 11px;
        font-weight: 700;
        color: var(--muted);
        cursor: pointer;
        flex-shrink: 0;
      ">Dismiss</button>
    `;
    document.body.appendChild(this.hudElement);
    
    const dismissBtn = this.hudElement.querySelector('#gamepad-hud-dismiss');
    dismissBtn?.addEventListener('click', () => this.hideHUD());
  }

  private removeHUD(): void {
    this.hudElement?.remove();
    this.hudElement = null;
  }

  private showHUD(message: string): void {
    if (!this.hudElement) return;
    const textEl = this.hudElement.querySelector('#gamepad-hud-text');
    if (textEl) textEl.textContent = message;
    this.hudElement.style.opacity = '1';
    this.hudElement.style.transform = 'translateY(0) scale(1)';
  }

  private hideHUD(): void {
    if (this.hudElement) {
      this.hudElement.style.opacity = '0';
      this.hudElement.style.transform = 'translateY(20px) scale(0.95)';
    }
  }

  private handleMouseMove(): void {
    if (!this.isControllerMode) return;
    if (this.mouseMoveTimeout) clearTimeout(this.mouseMoveTimeout);
    this.mouseMoveTimeout = window.setTimeout(() => {
      this.exitControllerMode();
    }, 500);
  }
}

let navigatorInstance: GamepadNavigator | null = null;

export function initGamepadNavigation(profile: string = 'xbox'): GamepadNavigator {
  if (navigatorInstance) {
    navigatorInstance.destroy();
  }
  navigatorInstance = new GamepadNavigator(profile);
  navigatorInstance.init();
  return navigatorInstance;
}

export function destroyGamepadNavigation(): void {
  navigatorInstance?.destroy();
  navigatorInstance = null;
}

export function getGamepadNavigator(): GamepadNavigator | null {
  return navigatorInstance;
}

export { GamepadNavigator, PROFILES, type GamepadProfile };