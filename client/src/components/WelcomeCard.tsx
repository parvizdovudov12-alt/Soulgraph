import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n";

interface WelcomeCardProps {
  hasGoal: boolean;
  onSetGoal: () => void;
  onCustomEvent: () => void;
}

export function WelcomeCard({ hasGoal, onSetGoal, onCustomEvent }: WelcomeCardProps) {
  const { language } = useLanguage();
  const copy =
    language === "ru"
      ? {
          title: "График ещё пустой",
          lead: "Три шага, и станет видно, куда движется жизнь.",
          stepGoal: "Поставьте одну цель. События начнут считаться относительно неё.",
          stepGoalDone: "Цель уже есть. Осталось записать первое действие.",
          stepLog: "Запишите сегодня кнопкой ниже — или своим текстом.",
          stepReturn: "Возвращайтесь каждый день: серия и полоска недели покажут ритм.",
          setGoal: "Поставить цель",
          custom: "Своё событие",
        }
      : {
          title: "The chart is still empty",
          lead: "Three steps, and the direction of your life becomes visible.",
          stepGoal: "Set one goal. Events will be read against it.",
          stepGoalDone: "The goal is set. Log the first action.",
          stepLog: "Log today with a button below, or write your own event.",
          stepReturn: "Come back each day. The streak and the week bar show the rhythm.",
          setGoal: "Set a goal",
          custom: "Custom event",
        };

  return (
    <section
      className="rounded-sm border border-[#22ab94]/35 bg-[linear-gradient(180deg,rgba(8,28,20,0.96),rgba(0,0,0,0.96))] px-3 py-3 text-white"
      data-testid="welcome-card"
    >
      <p className="text-sm font-semibold">{copy.title}</p>
      <p className="mt-1 text-[12px] leading-relaxed text-[#d7f7e3]">{copy.lead}</p>
      <ol className="mt-2 space-y-1.5 text-[12px] leading-relaxed text-[#d5ddd8]">
        <li>{hasGoal ? `1. ${copy.stepGoalDone}` : `1. ${copy.stepGoal}`}</li>
        <li>2. {copy.stepLog}</li>
        <li>3. {copy.stepReturn}</li>
      </ol>
      <div className="mt-3 flex flex-wrap gap-2">
        {hasGoal ? null : (
          <Button type="button" size="sm" onClick={onSetGoal} data-testid="button-welcome-set-goal">
            {copy.setGoal}
          </Button>
        )}
        <Button type="button" size="sm" variant="outline" onClick={onCustomEvent} data-testid="button-welcome-custom-event">
          {copy.custom}
        </Button>
      </div>
    </section>
  );
}
