import { BarChart3, Clock3, Lightbulb, Moon } from 'lucide-react';

export const NIGHT_REPORT_SECTIONS = [
  { id: 'night-overview', number: '01', label: 'Overview', icon: Moon },
  { id: 'night-switch-on', number: '02', label: 'Switch-On', icon: Clock3 },
  { id: 'night-performance', number: '03', label: 'Healthy Share', icon: BarChart3 },
  { id: 'night-lanterns', number: '04', label: 'Lantern Details', icon: Lightbulb },
];
