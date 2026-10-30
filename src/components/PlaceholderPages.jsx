/* eslint-disable react/prop-types */

function PlaceholderPage({ title, description, icon, features }) {
  return (
    <div className="p-8 space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2 flex items-center gap-3">
          <span className="text-4xl">{icon}</span>
          {title}
        </h1>
        <p className="text-gray-600 dark:text-gray-400">{description}</p>
      </div>

      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-8">
        <div className="text-center py-12">
          <div className="text-6xl mb-4">{icon}</div>
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">Coming Soon</h2>
          <p className="text-gray-600 dark:text-gray-400 mb-8 max-w-md mx-auto">
            This feature is being developed and will be available soon. Check back for updates!
          </p>
        </div>

        {features && features.length > 0 && (
          <div className="mt-12 grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="md:col-span-2">
              <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-4">
                Planned Features
              </h3>
            </div>
            {features.map((feature, index) => (
              <div key={index} className="bg-gray-50 dark:bg-gray-900 p-4 rounded-lg">
                <p className="font-medium text-gray-900 dark:text-white mb-1">{feature.title}</p>
                <p className="text-sm text-gray-600 dark:text-gray-400">{feature.description}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function GroupsPage() {
  return (
    <PlaceholderPage
      title="Groups"
      description="Organize and manage lantern groups"
      icon="👥"
      features={[
        { title: 'Create Groups', description: 'Group lanterns by location or function' },
        { title: 'Batch Control', description: 'Control multiple lanterns at once' },
        { title: 'Group Schedules', description: 'Apply schedules to entire groups' },
      ]}
    />
  );
}

export function SchedulesPage() {
  return (
    <PlaceholderPage
      title="Lighting Schedules"
      description="Create and manage time-based lighting profiles"
      icon="⏱️"
      features={[
        { title: 'Recurring Schedules', description: 'Set daily, weekly, or custom schedules' },
        { title: 'Holiday Management', description: 'Handle special dates and exceptions' },
        { title: 'Quick Profiles', description: 'Pre-configured profiles for common scenarios' },
      ]}
    />
  );
}

export function AlertsPage() {
  return (
    <PlaceholderPage
      title="Alerts & Notifications"
      description="Monitor system alerts and configure notifications"
      icon="🔔"
      features={[
        { title: 'Rule-based Alerts', description: 'Create custom alert rules' },
        { title: 'Multi-channel', description: 'Email, SMS, and in-app notifications' },
        { title: 'Alert History', description: 'View and analyze past alerts' },
      ]}
    />
  );
}

export function ReportsPage() {
  return (
    <PlaceholderPage
      title="Reports & Analytics"
      description="Generate detailed reports and analyze system performance"
      icon="📈"
      features={[
        { title: 'Energy Reports', description: 'Track energy consumption over time' },
        { title: 'Performance Metrics', description: 'Analyze system uptime and efficiency' },
        { title: 'Export Data', description: 'Download reports in multiple formats' },
      ]}
    />
  );
}

export function SettingsPage() {
  return (
    <PlaceholderPage
      title="Settings"
      description="Configure system and user preferences"
      icon="⚙️"
      features={[
        { title: 'User Management', description: 'Manage users and permissions' },
        { title: 'System Configuration', description: 'Configure API endpoints and timeouts' },
        { title: 'Theme Settings', description: 'Customize appearance and preferences' },
      ]}
    />
  );
}

const pages = {
  groups: GroupsPage,
  schedules: SchedulesPage,
  alerts: AlertsPage,
  reports: ReportsPage,
  settings: SettingsPage,
};

export default function PlaceholderPages({ page }) {
  const Page = pages[page] || GroupsPage;
  return <Page />;
}
