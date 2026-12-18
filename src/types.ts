export type LightingMode = 'day' | 'dusk' | 'night';

export type PointXZ = [number, number];

export interface EntrancePoint {
  label: string;
  x: number;
  z: number;
}

export interface BuildingPart {
  name: string;
  levels: number;
  height: number;
  polygon: PointXZ[];
}

export interface BuildingData {
  id: number;
  type: string;
  name: string;
  label: string;
  address: string;
  isAnchor: boolean;
  height: number;
  heightSource?: string;
  groundElev?: number | null;
  levels: number;
  roofShape: string;
  roofColour: string;
  buildingColour: string;
  area: number;
  center: PointXZ;
  polygon: PointXZ[];
  entrances: EntrancePoint[];
  parts?: BuildingPart[];
}

export interface RoadData {
  id: number;
  kind: string;
  name: string;
  width: number;
  surface: string;
  points: PointXZ[];
}

export interface AreaData {
  id: number;
  kind: string;
  area: number;
  polygon: PointXZ[];
}

export interface TreeData {
  x: number;
  z: number;
  source: string;
}

export interface StreetLabel {
  name: string;
  x: number;
  z: number;
}

export interface SceneBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface RailwayData {
  id: number;
  kind: string;
  points: PointXZ[];
}

export interface LandmarkData {
  name: string;
  x: number;
  z: number;
}

export interface SceneData {
  meta: {
    title: string;
    subtitle: string;
    center: { lat: number; lon: number };
    bounds: SceneBounds;
    halfSize: number;
    attribution: string;
  };
  buildings: BuildingData[];
  roads: RoadData[];
  railways: RailwayData[];
  areas: AreaData[];
  trees: TreeData[];
  streetLabels: StreetLabel[];
  landmarks: LandmarkData[];
}

export interface LabelItem {
  text: string;
  x: number;
  y: number;
  z: number;
  kind: 'anchor' | 'landmark' | 'building' | 'entrance' | 'street';
  priority: number;
  subtext?: string;
}
