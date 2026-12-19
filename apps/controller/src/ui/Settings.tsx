import { CONTROLLER_SETTING_RANGES, type ControllerSettings } from '@tiltball/config';
import type { Controller } from '../session/Controller.ts';

const LABELS: Record<keyof ControllerSettings, string> = {
  moveSensitivity: 'Move speed',
  tiltSensitivity: 'Tilt strength',
  maxAngle: 'Steepest paddle angle',
};

const UNITS: Record<keyof ControllerSettings, string> = { moveSensitivity: '×', tiltSensitivity: '×', maxAngle: '°' };

export function Settings({
  controller,
  settings,
  onClose,
}: {
  controller: Controller;
  settings: ControllerSettings;
  onClose: () => void;
}) {
  return (
    <div className="settings" role="dialog" aria-label="Settings">
      {(Object.keys(LABELS) as (keyof ControllerSettings)[]).map((key) => (
        <label key={key}>
          <span>{LABELS[key]}</span>
          <input
            type="range"
            {...CONTROLLER_SETTING_RANGES[key]}
            value={settings[key]}
            onChange={(event) => controller.changeSettings({ [key]: event.target.valueAsNumber })}
          />
          <output>
            {settings[key]}
            {UNITS[key]}
          </output>
        </label>
      ))}
      <div className="row">
        <button className="primary" onClick={onClose}>
          Done
        </button>
        <button onClick={() => controller.resetSettings()}>Reset</button>
      </div>
    </div>
  );
}
