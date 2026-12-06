import React, { useState } from 'react';
import { Check, Info, Tag, X } from 'lucide-react';
import type { Category } from '../types';
import { renderCategoryIcon } from '../utils/categoryIcons';
import { playActionClick } from '../utils/audio';
import { triggerHaptic } from '../utils/haptics';

interface CategoryPickerProps {
  categories: Category[];
  selectedCategoryId: string;
  onSelect: (categoryId: string) => void;
  label: string;
  accentType?: 'EXPENSE' | 'INCOME';
  compact?: boolean;
}

/**
 * Rút gọn tên danh mục còn vài ký tự đầu để hiển thị nhanh trên nút 1-chạm
 */
function getShortCategoryLabel(name: string): string {
  const cleaned = name.trim();
  if (cleaned.length <= 10) return cleaned;
  const words = cleaned.split(/\s+/);
  if (words.length >= 2) {
    const firstTwo = `${words[0]} ${words[1]}`;
    if (firstTwo.length <= 11) return firstTwo;
  }
  return `${cleaned.slice(0, 9)}…`;
}

export const CategoryPicker: React.FC<CategoryPickerProps> = ({
  categories,
  selectedCategoryId,
  onSelect,
  label,
  accentType = 'EXPENSE',
  compact = false
}) => {
  const [showLegend, setShowLegend] = useState<boolean>(false);

  const selectedCategory =
    categories.find((c) => c.id === selectedCategoryId) || categories[0];

  const isIncome = accentType === 'INCOME';

  return (
    <div className="space-y-1.5">
      {/* Hàng tiêu đề: Label + Tên đầy đủ đang chọn + Nút (i) tra cứu */}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <Tag className="w-3 h-3 text-[#78716C] shrink-0" />
          <span className="text-[11px] uppercase tracking-wider font-semibold text-[#78716C] shrink-0">
            {label}
          </span>
          {selectedCategory && (
            <span
              className={`text-[11px] font-semibold truncate ${
                isIncome ? 'text-[#047857]' : 'text-[#0F3D39]'
              }`}
            >
              • {selectedCategory.name}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            playActionClick();
            triggerHaptic(6);
            setShowLegend((prev) => !prev);
          }}
          className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold transition-colors cursor-pointer ${
            showLegend
              ? 'bg-[#0F3D39] text-white border-[#0F3D39]'
              : 'bg-[#FAF9F6] text-[#78716C] border-[#E6E2DA] hover:text-[#0F3D39] hover:border-[#0F3D39]/40'
          }`}
          title="Xem danh sách icon và tên danh mục đầy đủ"
          aria-expanded={showLegend}
        >
          <Info className="w-3 h-3" />
          <span>Chú thích</span>
        </button>
      </div>

      {/* Bảng chú thích đầy đủ (mở khi bấm nút (i)) */}
      {showLegend && (
        <div className="bg-[#FAF9F6] border border-[#E6E2DA] rounded-2xl p-2.5 shadow-sm space-y-2 animate-in fade-in slide-in-from-top-1 duration-150">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-[11px] font-bold text-[#1C1917]">
              Bảng icon danh mục ({categories.length})
            </span>
            <button
              type="button"
              onClick={() => setShowLegend(false)}
              className="p-1 rounded-lg text-[#78716C] hover:text-[#1C1917] hover:bg-white cursor-pointer"
              aria-label="Đóng chú thích danh mục"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-0.5">
            {categories.map((cat) => {
              const isSelected = selectedCategoryId === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    playActionClick();
                    triggerHaptic(8);
                    onSelect(cat.id);
                    setShowLegend(false);
                  }}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-left text-xs transition-colors cursor-pointer ${
                    isSelected
                      ? isIncome
                        ? 'bg-[#ECFDF5] border-[#10B981] text-[#047857] font-semibold'
                        : 'bg-[#E7EFEF] border-[#0F3D39] text-[#0F3D39] font-semibold'
                      : 'bg-white border-[#E6E2DA]/80 text-[#1C1917] hover:bg-[#F5F3EF]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-6 h-6 rounded-lg flex items-center justify-center shrink-0 bg-[#FAF9F6] border border-[#E6E2DA]/80">
                      {renderCategoryIcon(
                        cat.icon,
                        'w-3.5 h-3.5',
                        cat.color || (isIncome ? '#10B981' : '#0F3D39')
                      )}
                    </span>
                    <span className="truncate">{cat.name}</span>
                  </div>
                  {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Lưới chọn nhanh 1-chạm: Icon + vài ký tự */}
      <div className="flex flex-wrap gap-1.5">
        {categories.map((cat) => {
          const isSelected = selectedCategoryId === cat.id;
          const shortLabel = getShortCategoryLabel(cat.name);

          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                playActionClick();
                triggerHaptic(10);
                onSelect(cat.id);
              }}
              title={cat.name}
              className={`flex items-center gap-1.5 rounded-xl border transition-all cursor-pointer active:scale-95 ${
                compact ? 'px-2.5 py-1.5 min-h-[38px]' : 'px-2.5 py-2 min-h-[42px]'
              } ${
                isSelected
                  ? isIncome
                    ? 'bg-[#ECFDF5] border-[#10B981] text-[#047857] font-bold shadow-2xs ring-1 ring-[#10B981]/30'
                    : 'bg-[#E7EFEF] border-[#0F3D39] text-[#0F3D39] font-bold shadow-2xs ring-1 ring-[#0F3D39]/25'
                  : 'bg-[#FAF9F6] border-[#E6E2DA] text-[#1C1917] hover:bg-white hover:border-[#0F3D39]/40 font-medium'
              }`}
            >
              <span
                className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 border ${
                  isSelected
                    ? 'bg-white border-transparent shadow-2xs'
                    : 'bg-white border-[#E6E2DA]/80'
                }`}
              >
                {renderCategoryIcon(
                  cat.icon,
                  'w-3.5 h-3.5',
                  cat.color || (isIncome ? '#10B981' : '#0F3D39')
                )}
              </span>
              <span className="text-[11px] leading-tight whitespace-nowrap">
                {shortLabel}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
