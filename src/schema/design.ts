export type DesignProviderType =
  | 'lanhu'
  | 'figma'
  | 'jsdesign'
  | 'mastergo'
  | 'pixso'
  | 'local';

export interface DesignPage {
  id: string;
  name: string;
  provider: DesignProviderType;
  sourceUrl?: string;
  width: number;
  height: number;
  backgroundColor?: string;
  screenshotPath?: string;
  layers: DesignLayer[];
  assets: DesignAsset[];
  interactions?: DesignInteraction[];
  tokens?: DesignTokens;
  metadata?: Record<string, unknown>;
}

export interface DesignLayer {
  id: string;
  name: string;
  type:
    | 'page'
    | 'frame'
    | 'group'
    | 'component'
    | 'instance'
    | 'text'
    | 'image'
    | 'vector'
    | 'rect'
    | 'line'
    | 'unknown';

  x: number;
  y: number;
  width: number;
  height: number;

  visible?: boolean;
  opacity?: number;

  text?: string;

  style?: DesignStyle;

  children?: DesignLayer[];
  metadata?: Record<string, unknown>;
}

export interface DesignStyle {
  fill?: string;
  color?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number | string;
  lineHeight?: number;
  letterSpacing?: number;

  borderColor?: string;
  borderWidth?: number;
  borderRadius?: number;

  boxShadow?: string;
  opacity?: number;

  display?: string;
  flexDirection?: string;
  gap?: number;
  padding?: {
    top?: number;
    right?: number;
    bottom?: number;
    left?: number;
  };
}

export interface DesignAsset {
  id: string;
  name: string;
  type: 'svg' | 'png' | 'jpg' | 'jpeg' | 'webp' | 'gif' | 'unknown';
  url?: string;
  localPath?: string;
  width?: number;
  height?: number;
  layerId?: string;
  metadata?: Record<string, unknown>;
}

export interface DesignInteraction {
  id: string;
  sourceLayerId: string;
  event: 'click' | 'hover' | 'drag' | 'input' | 'unknown';
  action: 'navigate' | 'openModal' | 'closeModal' | 'changeState' | 'unknown';
  targetPageId?: string;
  targetLayerId?: string;
  metadata?: Record<string, unknown>;
}

export interface DesignTokens {
  colors: Array<{
    name: string;
    value: string;
    usage?: string;
  }>;

  typography: Array<{
    name: string;
    fontSize: number;
    lineHeight?: number;
    fontWeight?: number | string;
    color?: string;
  }>;

  radius: Array<{
    name: string;
    value: number;
  }>;

  shadows: Array<{
    name: string;
    value: string;
  }>;

  spacing: Array<{
    name: string;
    value: number;
  }>;
}
