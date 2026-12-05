import React, { useState, useMemo } from 'react';
import { ChevronLeft, ChevronRight, ChevronDown, Calendar, RotateCcw } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { playActionClick } from '../utils/audio';
import { triggerHaptic } from '../utils/haptics';
import { getCurrentYearMonth } from '../utils/currency';
import { BottomSheet } from './BottomSheet';

interface MonthPickerProps {
  className?: string;
}

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export const MonthPicker: React.FC<MonthPickerProps> = ({ className = '' }) => {
  const { currentYearMonth, setCurrentYearMonth, goToPreviousMonth, goToNextMonth } = useApp();

  const [isPickerOpen, setIsPickerOpen] = useState<boolean>(false);
  const [pickerYear, setPickerYear] = useState<number>(() => {
    const y = parseInt(currentYearMonth.split('-')[0], 10);
    return Number.isNaN(y) ? new Date().getFullYear() : y;
  });

  const todayYearMonth = useMemo(() => getCurrentYearMonth(), []);
  const isViewingCurrentMonth = currentYearMonth === todayYearMonth;

  const handleNav = (action: () => void) => {
    playActionClick();
    triggerHaptic(10);
    action();
  };

  const handleOpenPicker = () => {
    playActionClick();
    triggerHaptic(10);
    const activeYear = parseInt(currentYearMonth.split('-')[0], 10);
    setPickerYear(Number.isNaN(activeYear) ? new Date().getFullYear() : activeYear);
    setIsPickerOpen(true);
  };

  const handleSelectMonth = (year: number, monthNum: number) => {
    playActionClick();
    triggerHaptic(12);
    const ym = `${year}-${String(monthNum).padStart(2, '0')}`;
    setCurrentYearMonth(ym);
    setIsPickerOpen(false);
  };

  const handleJumpToTodayMonth = () => {
    playActionClick();
    triggerHaptic(12);
    setCurrentYearMonth(todayYearMonth);
    setIsPickerOpen(false);
  };

  const formatLabel = (ym: string) => {
    const [year, month] = ym.split('-');
    return `Tháng ${month}/${year}`;
  };

  return (
    <>
      <div className={`flex items-center bg-white border border-[#E6E2DA] rounded-2xl p-1 shadow-2xs ${className}`}>
        <button
          type="button"
          onClick={() => handleNav(goToPreviousMonth)}
          className="w-8 h-8 flex items-center justify-center rounded-xl text-[#78716C] hover:text-[#1C1917] hover:bg-[#F5F3EF] active:scale-95 transition-all tactile-btn cursor-pointer"
          title="Tháng trước"
          aria-label="Tháng trước"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={handleOpenPicker}
          className="flex items-center gap-1.5 px-3 h-8 min-w-[125px] justify-center rounded-xl hover:bg-[#F5F3EF] active:scale-95 transition-all select-none cursor-pointer"
          title="Chạm để chọn nhanh tháng / năm"
          aria-label="Chọn tháng và năm"
        >
          <Calendar className="w-3.5 h-3.5 text-[#0F3D39] shrink-0" />
          <span className="text-xs font-bold text-[#1C1917] font-mono tracking-tight whitespace-nowrap">
            {formatLabel(currentYearMonth)}
          </span>
          <ChevronDown className="w-3 h-3 text-[#78716C] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => handleNav(goToNextMonth)}
          className="w-8 h-8 flex items-center justify-center rounded-xl text-[#78716C] hover:text-[#1C1917] hover:bg-[#F5F3EF] active:scale-95 transition-all tactile-btn cursor-pointer"
          title="Tháng sau"
          aria-label="Tháng sau"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <BottomSheet
        isOpen={isPickerOpen}
        onClose={() => setIsPickerOpen(false)}
        title="Chọn tháng & năm"
        subtitle="Chạm nhanh vào tháng bạn muốn xem sổ cái và báo cáo"
        icon={
          <div className="w-9 h-9 rounded-2xl bg-[#E7EFEF] text-[#0F3D39] flex items-center justify-center">
            <Calendar className="w-4 h-4" />
          </div>
        }
        footer={
          <div className="p-3 sm:p-4 bg-white border-t border-[#E6E2DA] flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={isViewingCurrentMonth}
              onClick={handleJumpToTodayMonth}
              className={`w-full min-h-[44px] py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                isViewingCurrentMonth
                  ? 'bg-[#F5F3EF] text-[#A8A29E] border border-[#E6E2DA] cursor-default'
                  : 'bg-[#0F3D39] hover:bg-[#174E4A] text-white shadow-2xs active:scale-98'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>
                {isViewingCurrentMonth
                  ? `Đang xem tháng hiện tại (${formatLabel(todayYearMonth)})`
                  : `Về tháng hiện tại (${formatLabel(todayYearMonth)})`}
              </span>
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          {/* Bộ chuyển năm */}
          <div className="flex items-center justify-between bg-[#FAF9F6] border border-[#E6E2DA] rounded-2xl p-1.5">
            <button
              type="button"
              onClick={() => {
                playActionClick();
                triggerHaptic(8);
                setPickerYear((y) => y - 1);
              }}
              className="w-10 h-10 flex items-center justify-center rounded-xl bg-white border border-[#E6E2DA] text-[#1C1917] hover:bg-[#F5F3EF] active:scale-95 transition-all cursor-pointer"
              aria-label="Năm trước"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="text-center">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#78716C] block">
                Năm tài chính
              </span>
              <span className="text-base font-bold font-mono text-[#1C1917] tabular-nums">
                {pickerYear}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                playActionClick();
                triggerHaptic(8);
                setPickerYear((y) => y + 1);
              }}
              className="w-10 h-10 flex items-center justify-center rounded-xl bg-white border border-[#E6E2DA] text-[#1C1917] hover:bg-[#F5F3EF] active:scale-95 transition-all cursor-pointer"
              aria-label="Năm sau"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Lưới 12 tháng 1-chạm */}
          <div className="grid grid-cols-3 gap-2">
            {MONTHS.map((m) => {
              const ym = `${pickerYear}-${String(m).padStart(2, '0')}`;
              const isSelected = ym === currentYearMonth;
              const isTodayMonth = ym === todayYearMonth;

              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleSelectMonth(pickerYear, m)}
                  className={`min-h-[52px] rounded-2xl border p-2 flex flex-col items-center justify-center transition-all active:scale-95 cursor-pointer ${
                    isSelected
                      ? 'bg-[#0F3D39] text-white border-[#0F3D39] shadow-xs'
                      : isTodayMonth
                      ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] hover:bg-[#FEF3C7]/60'
                      : 'bg-[#FAF9F6] text-[#1C1917] border-[#E6E2DA] hover:bg-white hover:border-[#0F3D39]/40'
                  }`}
                >
                  <span className="text-xs font-bold font-mono tabular-nums">
                    Tháng {String(m).padStart(2, '0')}
                  </span>
                  {isTodayMonth && (
                    <span
                      className={`text-[10px] font-medium mt-0.5 ${
                        isSelected ? 'text-[#A7F3D0]' : 'text-[#B45309]'
                      }`}
                    >
                      Hiện tại
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </BottomSheet>
    </>
  );
};
