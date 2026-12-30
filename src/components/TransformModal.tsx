import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useStudioStore } from '../store/useStudioStore';
import {
  imageDataToDataURL,
  resizeImageData,
  rotateFreeRotSprite,
  scale2xImageData,
  skewImageData,
} from '../engine/pixelOps';
import { BlenderSlider, ProButton, ProToggle } from './ui/ProControls';

export const TransformModal: React.FC = () => {
  const s = useStudioStore();
  const [angle, setAngle] = useState(0);
  const [skewX, setSkewX] = useState(0);
  const [skewY, setSkewY] = useState(0);
  const [newW, setNewW] = useState(s.width);
  const [newH, setNewH] = useState(s.height);
  const [allFrames, setAllFrames] = useState(false);

  const previewUrl = useMemo(() => {
    if (!s.showTransformModal) return '';
    let img = s.getCompositeFrame(s.activeFrameIndex);
    if (angle !== 0) img = rotateFreeRotSprite(img, angle);
    if (skewX !== 0 || skewY !== 0) img = skewImageData(img, skewX, skewY);
    return imageDataToDataURL(img, 1);
  }, [s.showTransformModal, s.activeFrameIndex, s.canvasVersion, angle, skewX, skewY]);

  if (!s.showTransformModal) return null;

  const close = () => {
    setAngle(0); setSkewX(0); setSkewY(0);
    s.setModal('showTransformModal', false);
  };

  const applyRotSkew = () => {
    s.applyFilterToActiveCel(
      (img) => {
        let out = img;
        if (angle !== 0) out = rotateFreeRotSprite(out, angle);
        if (skewX !== 0 || skewY !== 0) out = skewImageData(out, skewX, skewY);
        return out;
      },
      allFrames,
      `Transform (${angle}°)`
    );
    s.addToast('Transformation RotSprite/Skew appliquée', 'success');
    close();
  };

  const applyScale2x = () => {
    s.transformProjectCanvas(s.width * 2, s.height * 2, (img) => scale2xImageData(img), 'Scale2x (EPX)');
    s.addToast(`Canvas doublé en ${s.width * 2}×${s.height * 2} (Scale2x EPX)`, 'success');
    close();
  };

  const applyResize = () => {
    s.transformProjectCanvas(newW, newH, (img) => resizeImageData(img, newW, newH, 'nearest'), `Resize ${newW}×${newH}`);
    s.addToast(`Canvas redimensionné en ${newW}×${newH}`, 'success');
    close();
  };

  return (
    <div className="fixed inset-0 bg-black/65 flex items-center justify-center z-50">
      <div className="w-[460px] bg-[#222225] border border-[#424249] rounded-[4px] shadow-2xl overflow-hidden">
        <div className="h-[30px] px-3 bg-[#26262a] border-b border-[#333338] flex items-center justify-between">
          <span className="text-[12px] font-semibold text-[#e4e4e7]">Transformation Précise (RotSprite / Skew / Scale2x)</span>
          <button type="button" onClick={close} className="text-[#a1a1aa] hover:text-white cursor-pointer"><X size={14} /></button>
        </div>

        <div className="p-3.5 space-y-3">
          <div className="h-36 rounded-[3px] checker-bg border border-[#333338] flex items-center justify-center">
            {previewUrl && <img src={previewUrl} alt="preview" className="w-28 h-28 object-contain pixelated" />}
          </div>

          <div className="space-y-1.5">
            <BlenderSlider label="Rotation RotSprite" value={angle} min={-180} max={180} unit="°" onChange={setAngle} showArrows />
            <div className="grid grid-cols-2 gap-1.5">
              <BlenderSlider label="Skew X" value={skewX} min={-45} max={45} unit="°" onChange={setSkewX} showArrows />
              <BlenderSlider label="Skew Y" value={skewY} min={-45} max={45} unit="°" onChange={setSkewY} showArrows />
            </div>
            <div className="flex items-center justify-between pt-1">
              <ProToggle compact checked={allFrames} onChange={setAllFrames} label="Appliquer à toutes les frames" />
              <ProButton variant="primary" onClick={applyRotSkew}>Appliquer Rot / Skew</ProButton>
            </div>
          </div>

          <div className="border-t border-[#333338] pt-2.5 space-y-2">
            <div className="text-[10px] uppercase tracking-wider text-[#a1a1aa] font-semibold">Redimensionnement Pixel-Art</div>
            <div className="grid grid-cols-2 gap-1.5">
              <BlenderSlider label="Largeur" value={newW} min={4} max={1024} unit="px" onChange={setNewW} showArrows />
              <BlenderSlider label="Hauteur" value={newH} min={4} max={1024} unit="px" onChange={setNewH} showArrows />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <ProButton onClick={applyResize}>Nearest ({newW}×{newH})</ProButton>
              <ProButton onClick={applyScale2x}>Scale2x EPX ({s.width * 2}×{s.height * 2})</ProButton>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
