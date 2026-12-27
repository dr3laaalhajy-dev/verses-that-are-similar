import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X, BookOpen } from 'lucide-react';
import { IslamicInfoSettingsForm, IslamicInfoSettings } from './challenge/IslamicInfoSettingsForm';
import { useBackLayer } from '../lib/backLayers';

interface IslamicRoomConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedCategories: string[];
  onSelectCategories: (cats: string[]) => void;
  selectedLevels: (1 | 2 | 3)[];
  onSelectLevels: (lvls: (1 | 2 | 3)[]) => void;
  selectedTopics: string[];
  onSelectTopics: (topics: string[]) => void;
  topicQuestionCounts: Record<string, number>;
  onUpdateTopicCount: (topic: string, count: number) => void;
}

const IslamicRoomConfigModal: React.FC<IslamicRoomConfigModalProps> = ({
  isOpen,
  onClose,
  selectedCategories = ['akida'],
  onSelectCategories,
  selectedLevels = [1],
  onSelectLevels,
  selectedTopics = ['all'],
  onSelectTopics,
  topicQuestionCounts = {},
  onUpdateTopicCount,
}) => {
  useBackLayer(isOpen, onClose);
  // Body scroll lock when modal is open
  useEffect(() => {
    if (isOpen) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const currentQuestionsCount = selectedTopics.includes('all')
    ? (topicQuestionCounts['all'] || 5)
    : selectedTopics.reduce((sum, t) => sum + (topicQuestionCounts[t] || 0), 0);

  const handleFormChange = (newSettings: IslamicInfoSettings) => {
    onSelectCategories(newSettings.categories);
    onSelectLevels(newSettings.levels);
    onSelectTopics(newSettings.topics);
    Object.entries(newSettings.topicCounts).forEach(([topic, count]) => {
      onUpdateTopicCount(topic, count);
    });
  };

  const modalContent = (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto"
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 10 }}
          onClick={(e) => e.stopPropagation()}
          className="bg-white dark:bg-[#181D21] rounded-3xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 text-right p-5 sm:p-6"
          dir="rtl"
        >
          <div className="flex items-center justify-between pb-4 mb-4 border-b-[0.5px] border-[#efeae0] dark:border-zinc-800">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#fef3c7] dark:bg-amber-950/40 border border-[#fde68a] dark:border-amber-700/40 flex items-center justify-center text-[#92400e] dark:text-amber-300 shrink-0">
                <BookOpen className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-[#1c1917] dark:text-zinc-100">إعدادات المعلومات الإسلامية</h3>
                <p className="text-xs text-[#78716c] dark:text-zinc-400">خصص المجالات والمستويات والمواضيع المطلوبة</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-zinc-800 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#57534e] dark:text-zinc-300 hover:bg-[#f1ece0] dark:hover:bg-zinc-700 flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <IslamicInfoSettingsForm
            settings={{
              categories: selectedCategories,
              levels: selectedLevels,
              topics: selectedTopics,
              topicCounts: topicQuestionCounts,
              questionsCount: currentQuestionsCount
            }}
            onChange={handleFormChange}
            onSave={() => onClose()}
            onCancel={onClose}
            saveButtonText="تأكيد الإعدادات والمتابعة"
            showActionButtons={true}
          />
        </motion.div>
      </div>
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};

export default IslamicRoomConfigModal;
