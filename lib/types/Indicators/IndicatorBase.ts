import { EmSmartPtr } from '../EmSmartPtr';
import { IndicatorData } from './IndicatorData';

export class IndicatorBase extends EmSmartPtr {
  SetSource(baseIndicator: IndicatorData): void {}
  SetName(name: string): void {}
  SetUid(uid: string): void {}
  GetUid(): string { return ''; }
  SetSourceValueIndex(index: number): void {}
  GetModeCount(): number { return 0; }
  GetEntry(shift: number): IndicatorDataEntry { return 0; }
}
