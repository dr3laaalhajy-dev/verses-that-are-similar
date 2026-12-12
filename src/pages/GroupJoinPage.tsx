import React from 'react';
import { motion } from 'framer-motion';
import { RefreshCw, Plus, Zap, Users, Lock, Globe, Clock, Play, Crown } from 'lucide-react';
import { View } from '../types/challenges';
import { GroupGuideHeaderButton } from '../components/GroupGuideModal';
import { HubGroupLabel, HubGroup, HubRow, HubBadge, HubBackButton, HubRowAction } from '../components/hub/HubList';
import { router } from '../services/router';

export interface GroupJoinPageProps {
  setView: (view: View) => void;
  fetchAvailableRooms: (force?: boolean) => void;
  isLoadingRooms: boolean;
  isRefreshing?: boolean;
  availableRooms: any[];
  setRooms?: React.Dispatch<React.SetStateAction<any[]>>;
  playerUsername: string | null;
  playerName: string | null;
  handleJoinV1: (id: string) => void;
  setPrivateRoomModal: (modal: any) => void;
  isJoiningRoom: boolean;
}

export const GroupJoinPage: React.FC<GroupJoinPageProps> = ({
  setView,
  fetchAvailableRooms,
  isLoadingRooms,
  isRefreshing,
  availableRooms,
  setRooms,
  playerUsername,
  playerName,
  handleJoinV1,
  setPrivateRoomModal,
  isJoiningRoom
}) => {
  // Requirement 1: Prevent room duplication when receiving room updates
  // setRooms(prev => prev.some(r => r.id === newRoom.id) ? prev.map(r => r.id === newRoom.id ? newRoom : r) : [...prev, newRoom]);
  const updateRoomInList = React.useCallback((newRoom: any) => {
    if (!newRoom || !newRoom.id || !setRooms) return;
    setRooms(prev => prev.some(r => r.id === newRoom.id) ? prev.map(r => r.id === newRoom.id ? newRoom : r) : [...prev, newRoom]);
  }, [setRooms]);
  /** Open a room: own room or public goes straight in, a private room asks for its password. */
  const openRoom = (r: any, isMyRoom: boolean) => {
    if (isMyRoom) {
      handleJoinV1(r.id);
    } else if (r.isPrivate) {
      setPrivateRoomModal({
        isOpen: true,
        room: r,
        password: '',
        error: undefined
      });
    } else {
      handleJoinV1(r.id);
    }
  };

  return (
    <motion.div
      key="group_join"
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98 }}
      className="w-full max-w-2xl mx-auto pt-3 pb-36 sm:pb-48 text-right"
      dir="rtl"
    >
      {/* Header with Back and Refresh */}
      <div className="mb-3">
        <HubBackButton
          label="العودة للتحديات"
          onClick={() => {
            setView('challenges');
            router.replace('/challenges');
          }}
        />
      </div>
      <div className="flex items-start justify-between gap-3 px-1.5">
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-[#1c1917] dark:text-regalGold-100">التحدي الجماعي</h2>
          <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-1">قائمة الغرف المتاحة للتحدي المباشر</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Group challenge guide: rules, points, how to play */}
          <GroupGuideHeaderButton />
          <button
            onClick={() => fetchAvailableRooms(true)}
            disabled={isLoadingRooms}
            className="p-2 sm:p-2.5 rounded-xl bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 hover:bg-[#faf8f2] text-[#44403c] dark:text-regalGold-200 flex items-center gap-1.5 text-xs cursor-pointer disabled:opacity-60 transition-colors"
            title="تحديث قائمة الغرف"
            aria-label="تحديث قائمة الغرف"
          >
            <RefreshCw className={`w-4 h-4 ${isLoadingRooms ? 'animate-spin text-[#065f46]' : ''}`} />
            <span className="hidden sm:inline">تحديث</span>
          </button>
        </div>
      </div>

      {isRefreshing ? (
        /* عرض مساحة فارغة تحافظ على لون/نقشة الخلفية لتعطي إيحاء التفريغ */
        <div className="flex-1 flex items-center justify-center min-h-[50vh] pointer-events-none select-none">
          {/* مساحة فارغة تحافظ على الخلفية */}
        </div>
      ) : (
        <div className="content-container animate-fade-in">
          {/* إنشاء غرفة جديدة */}
          <HubGroupLabel>غرفتك</HubGroupLabel>
          <HubGroup>
            <HubRow
              id="create-room"
              icon={<Plus className="w-5 h-5" />}
              bg="#064e3b"
              color="#ffffff"
              title="إنشاء غرفة تحدي جديدة"
              badge={<HubBadge tone="amber"><Crown className="w-3 h-3" />مضيف</HubBadge>}
              sub="خصص المهارات، عدد الأسئلة والمؤقت ثم نافس أصدقاءك"
              onClick={() => setView('group_create')}
            />
          </HubGroup>

          {/* Available Rooms List */}
          <div className="flex items-center justify-between mt-5 mb-1.5 mx-1.5">
            <span className="flex items-center gap-1.5 text-xs text-[#78716c] dark:text-regalGold-300/75">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <span>الغرف المتاحة حالياً ({availableRooms.length})</span>
            </span>
            <span className="text-[11px] text-[#a8a29e]">تتحدث تلقائياً</span>
          </div>

          {isLoadingRooms && availableRooms.length === 0 ? (
            <HubGroup>
              <div className="p-10 text-center">
                <div className="w-7 h-7 border-2 border-[#065f46] border-t-transparent rounded-full animate-spin mx-auto mb-3" />
                <p className="text-xs text-[#78716c]">جاري تحميل الغرف النشطة...</p>
              </div>
            </HubGroup>
          ) : availableRooms.length === 0 ? (
            <HubGroup>
              <div className="p-6 text-center space-y-3">
                <span className="w-12 h-12 bg-[#f5f5f4] dark:bg-obsidian-800 text-[#a8a29e] rounded-xl flex items-center justify-center mx-auto">
                  <Users className="w-6 h-6" />
                </span>
                <div>
                  <h3 className="text-[15px] font-medium text-[#1c1917] dark:text-regalGold-100 mb-1">لا توجد غرف قيد الانتظار حالياً</h3>
                  <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 max-w-xs mx-auto leading-relaxed">
                    جميع التحديات بدأت أو تم إنهاؤها. بادر بإنشاء غرفتك ليراها الآخرون وينضموا إليك!
                  </p>
                </div>
                <button
                  onClick={() => setView('group_create')}
                  className="px-4 py-2.5 bg-[#064e3b] hover:bg-[#065f46] text-white rounded-xl text-xs font-medium active:scale-95 inline-flex items-center gap-1.5 cursor-pointer transition-all"
                >
                  <Plus className="w-4 h-4" />
                  <span>إنشاء غرفة جديدة</span>
                </button>
              </div>
            </HubGroup>
          ) : (
            <HubGroup>
              {availableRooms.map((r: any) => {
                const isMyRoom = Boolean(
                  (r.hostUsername && playerUsername && r.hostUsername.toLowerCase() === playerUsername.toLowerCase()) ||
                  (r.hostName && playerName && r.hostName === playerName)
                );

                const createdTime = r.createdAt ? new Date(r.createdAt).getTime() : Date.now();
                const elapsedMs = Date.now() - createdTime;
                const remainingMins = Math.max(1, Math.min(10, Math.ceil((10 * 60 * 1000 - elapsedMs) / (60 * 1000))));

                return (
                  <HubRow
                    key={r.id}
                    as="div"
                    id={`room-${r.id}`}
                    icon={isMyRoom ? <Crown className="w-5 h-5" /> : r.isPrivate ? <Lock className="w-5 h-5" /> : <Globe className="w-5 h-5" />}
                    bg={isMyRoom ? '#fef3c7' : r.isPrivate ? '#ffedd5' : '#d1fae5'}
                    color={isMyRoom ? '#b45309' : r.isPrivate ? '#c2410c' : '#065f46'}
                    title={r.name || 'غرفة التحدي'}
                    badge={
                      isMyRoom ? <HubBadge tone="amber">غرفتك</HubBadge>
                        : r.isPrivate ? <HubBadge tone="stone">خاصة</HubBadge>
                        : <HubBadge>عامة</HubBadge>
                    }
                    sub={
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>المنشئ: {isMyRoom ? 'أنت' : (r.hostName || 'متسابق')}</span>
                        <span className="inline-flex items-center gap-0.5"><Users className="w-3 h-3" />{r.participantCount}</span>
                        <span>{r.questionCount} أسئلة</span>
                        {r.timePerQuestion > 0 && (
                          <span className="inline-flex items-center gap-0.5"><Clock className="w-3 h-3" />{r.timePerQuestion} ث</span>
                        )}
                        <span className="text-[#b45309] dark:text-amber-300">صالحة لـ {remainingMins} د</span>
                      </span>
                    }
                    onClick={() => openRoom(r, isMyRoom)}
                    trailing={
                      <HubRowAction primary disabled={isJoiningRoom} onClick={() => openRoom(r, isMyRoom)}>
                        {isMyRoom ? (
                          <><Play className="w-3.5 h-3.5 fill-current" /><span>دخول</span></>
                        ) : r.isPrivate ? (
                          <><Lock className="w-3.5 h-3.5" /><span>انضمام</span></>
                        ) : (
                          <><Zap className="w-3.5 h-3.5" /><span>انضمام</span></>
                        )}
                      </HubRowAction>
                    }
                  />
                );
              })}
            </HubGroup>
          )}
        </div>
      )}
    </motion.div>
  );
};

export default GroupJoinPage;
