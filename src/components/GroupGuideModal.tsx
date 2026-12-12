/**
 * "دليل التحدي الجماعي": the group topic of "دليل متين" (src/components/guide/GuideModal.tsx).
 * Kept names for the group screens: GroupGuideModal, GroupGuideButton, GroupGuideHeaderButton.
 */
import React, { useState } from 'react';
import { BookOpen } from 'lucide-react';
import { GROUP_GUIDE_TITLE } from '../content/guide/group';
import { GuideButton, GuideModal } from './guide/GuideModal';

interface GroupGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const GroupGuideModal: React.FC<GroupGuideModalProps> = ({ isOpen, onClose }) => (
  <GuideModal isOpen={isOpen} onClose={onClose} topicId="group" />
);

/** The "دليل" button; opens the group guide. */
export const GroupGuideButton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <GuideButton topicId="group" className={className} />
);

/** Header button of the group rooms list: same size as "الرئيسية" / "تحديث", solid brand emerald. */
export const GroupGuideHeaderButton: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="p-2 sm:p-2.5 rounded-xl bg-brand-emerald text-white font-bold flex items-center gap-1.5 text-xs sm:text-sm border border-brand-emerald shadow-xs hover:bg-emerald-800 hover:border-emerald-800 active:bg-emerald-950 transition-colors cursor-pointer shrink-0 focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300/60"
        title={GROUP_GUIDE_TITLE}
        aria-label={GROUP_GUIDE_TITLE}
      >
        <BookOpen className="w-4 h-4" />
        <span>دليل</span>
      </button>
      <GroupGuideModal isOpen={isOpen} onClose={() => setIsOpen(false)} />
    </>
  );
};

export default GroupGuideModal;
