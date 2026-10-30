/*
 * The Statistics page's chart container: it waits for a measured size before drawing.
 *
 * Moved verbatim out of StatisticsPage.jsx.
 */
import { ResponsiveContainer as RechartsResponsiveContainer } from 'recharts';
import LazyChartMount from './LazyChartMount';
import { INITIAL_CHART_DIMENSION } from '../statisticsConstants';

function ResponsiveContainer(props) {
  return (
    <LazyChartMount>
      <RechartsResponsiveContainer
        {...props}
        initialDimension={INITIAL_CHART_DIMENSION}
        minWidth={0}
        minHeight={0}
      />
    </LazyChartMount>
  );
}

export { ResponsiveContainer };
