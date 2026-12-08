import React from 'react';

export const MIcon: React.FC<{
  name: string;
  filled?: boolean;
  size?: number;
  className?: string;
}> = ({ name, filled = false, size = 22, className = '' }) => (
  <span
    className={`material-symbols-rounded select-none ${className}`}
    style={{
      fontSize: `${size}px`,
      fontVariationSettings: `'FILL' ${filled ? 1 : 0}, 'wght' ${filled ? 500 : 400}, 'GRAD' 0, 'opsz' ${size}`,
    }}
    aria-hidden="true"
  >
    {name}
  </span>
);

const LEGACY_EMOJI_TO_SYMBOL: Record<string, string> = {
  '🏠': 'home',
  '🛒': 'shopping_cart',
  '✅': 'checklist',
  '📋': 'list_alt',
  '📝': 'edit_note',
  '🧹': 'cleaning_services',
  '🎁': 'redeem',
  '🎉': 'celebration',
  '✨': 'auto_awesome',
  '🍽️': 'restaurant',
  '⭐': 'star',
  '🍦': 'icecream',
  '⏱️': 'timer',
  '🙂': 'person',
  '😊': 'face',
  '👩': 'face_3',
  '👨': 'face_6',
  '👧': 'face_4',
  '👦': 'child_care',
  '🧑': 'person',
  '👶': 'child_care',
};

/**
 * Renders an uploaded profile photo ("img:<url>"), a Material Symbol ("ms:<symbol>"),
 * or automatically upgrades any legacy emoji to its crisp Material Symbol equivalent.
 */
export const SmartGlyph: React.FC<{
  value: string;
  size?: number;
  filled?: boolean;
  className?: string;
}> = ({ value, size = 24, filled = true, className = '' }) => {
  if (value?.startsWith('img:')) {
    return (
      <img
        src={value.slice(4)}
        alt=""
        className={`w-full h-full object-cover rounded-full select-none ${className}`}
      />
    );
  }
  if (value?.startsWith('ms:')) {
    return <MIcon name={value.slice(3)} filled={filled} size={size} className={className} />;
  }
  const mapped = value ? LEGACY_EMOJI_TO_SYMBOL[value.trim()] : undefined;
  if (mapped) {
    return <MIcon name={mapped} filled={filled} size={size} className={className} />;
  }
  return <MIcon name="person" filled={filled} size={size} className={className} />;
};

export const PROFILE_ICONS = [
  'ms:face',
  'ms:face_2',
  'ms:face_3',
  'ms:face_4',
  'ms:face_5',
  'ms:face_6',
  'ms:child_care',
  'ms:person',
  'ms:diversity_3',
  'ms:home',
  'ms:pets',
  'ms:school',
  'ms:sports_soccer',
  'ms:sports_basketball',
  'ms:music_note',
  'ms:palette',
  'ms:science',
  'ms:auto_stories',
];

export const TASK_ICONS = [
  'ms:dentistry',
  'ms:bed',
  'ms:checkroom',
  'ms:soap',
  'ms:backpack',
  'ms:menu_book',
  'ms:cleaning_services',
  'ms:dishwasher_gen',
  'ms:pets',
  'ms:delete',
  'ms:piano',
  'ms:sports_soccer',
  'ms:laundry',
  'ms:restaurant',
  'ms:water_drop',
  'ms:bedtime',
  'ms:fitness_center',
  'ms:yard',
  'ms:recycling',
  'ms:lunch_dining',
  'ms:school',
  'ms:brush',
];

export const REWARD_ICONS = [
  'ms:icecream',
  'ms:sports_esports',
  'ms:movie',
  'ms:redeem',
  'ms:local_pizza',
  'ms:park',
  'ms:toys',
  'ms:headphones',
  'ms:flight_takeoff',
  'ms:cake',
  'ms:stars',
  'ms:celebration',
  'ms:shopping_bag',
  'ms:attractions',
  'ms:cookie',
  'ms:weekend',
];

export const IconPickerGrid: React.FC<{
  value: string;
  onChange: (val: string) => void;
  category: 'profile' | 'task' | 'reward';
}> = ({ value, onChange, category }) => {
  const icons =
    category === 'profile' ? PROFILE_ICONS : category === 'task' ? TASK_ICONS : REWARD_ICONS;

  return (
    <div className="flex flex-wrap gap-2">
      {icons.map((ic) => {
        const active = value === ic;
        return (
          <button
            key={ic}
            type="button"
            onClick={() => onChange(ic)}
            className={`w-11 h-11 rounded-2xl flex items-center justify-center transition shrink-0 ${
              active
                ? 'm3-pill-active ring-2 ring-primary scale-105'
                : 'bg-muted/60 hover:bg-accent/50 text-foreground/80'
            }`}
          >
            <SmartGlyph value={ic} size={22} filled={active} />
          </button>
        );
      })}
    </div>
  );
};
