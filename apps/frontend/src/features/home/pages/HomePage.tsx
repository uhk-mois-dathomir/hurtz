import { localizeBranchInstructions } from '../../../shared/i18n/branch-instructions';
import { queryKeys } from '../../../shared/api/query-keys';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { PageHeader } from '../../../shared/components/PageHeader';
import { ErrorPanel } from '../../../shared/components/ErrorPanel';
import { LoadingPanel } from '../../../shared/components/QueryPanel';
import { useT } from '../../../shared/i18n/translate';
import { formatMoney } from '../../../shared/utils/money';
import { getCatalogueSummary, getBranchDetails } from '../../vehicles/api/vehicles.api';

const categories = [
  ['ECONOMY', 'car-side'],
  ['COMPACT', 'car'],
  ['SUV', 'truck-monster'],
  ['VAN', 'van-shuttle'],
  ['PREMIUM', 'gem'],
] as const;
const steps = [
  [
    'magnifying-glass',
    'Choose your car',
    'Choose a car and dates. Check availability and the final quote online.',
  ],
  [
    'calendar-check',
    'Confirm your reservation',
    'Sign in or create an account, review the price and confirm your booking.',
  ],
  [
    'key',
    'Collect the keys',
    'Bring your identity document and driving licence to the pick-up branch.',
  ],
  [
    'flag-checkered',
    'Return your car',
    'Return the car at the agreed time and branch. Follow the fuel instructions agreed at pick-up.',
  ],
] as const;
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function branchPhoto(branchName: string, index: number): string {
  if (/moravsk/i.test(branchName)) return '/images/branch-moravske-predmesti.webp';
  if (/kuklen/i.test(branchName)) return '/images/branch-kukleny.webp';
  return index % 2 === 0 ? '/images/branch-kukleny.webp' : '/images/branch-moravske-predmesti.webp';
}

export function HomePage() {
  const tr = useT();
  const summary = useQuery({
    queryKey: [queryKeys.catalogueSummary],
    queryFn: getCatalogueSummary,
    staleTime: 300_000,
  });
  const branches = useQuery({
    queryKey: [queryKeys.branches],
    queryFn: getBranchDetails,
    staleTime: 300_000,
  });
  return (
    <div className="home-page wa-stack wa-gap-3xl">
      <PageHeader title={tr('Welcome to Hurtz')} description={tr('Car rental. Simply online.')} />
      <section className="home-intro" aria-labelledby="home-title">
        <div className="home-intro-copy wa-stack wa-gap-l">
          <h2 id="home-title" className="home-title">
            {tr('For the weekend.')}
            <br />
            {tr('For the everyday.')}
            <br />
            <span>{tr('For your journey.')}</span>
          </h2>
          <p>
            {tr(
              'City streets, a family trip or a bigger move. Find the car that fits your plans and book it online.',
            )}
          </p>
          <div className="wa-cluster wa-gap-s">
            <Link className="wa-button wa-brand wa-accent wa-size-l" to="/">
              {tr('Explore cars')}
            </Link>
            <a className="wa-button wa-neutral wa-outlined wa-size-l" href="#how-it-works">
              {tr('How it works')}
            </a>
          </div>
        </div>
        <div className="home-image-caption">
          <wa-icon name="car-side"></wa-icon>
          <span>HURTZ / {tr('Ready for your next journey')}</span>
        </div>
      </section>
      {summary.data && (
        <div className="home-numbers wa-cluster wa-gap-2xl">
          <div>
            <strong>{summary.data.totalVehicles}</strong>
            <span>{tr('cars in our catalogue')}</span>
          </div>
          <div>
            <strong>{branches.data?.length ?? '—'}</strong>
            <span>{tr('pick-up branches')}</span>
          </div>
          <div>
            <strong>5</strong>
            <span>{tr('vehicle categories')}</span>
          </div>
          <div>
            <strong>{tr('Online')}</strong>
            <span>{tr('reservation management')}</span>
          </div>
        </div>
      )}
      <section className="home-benefits wa-grid wa-gap-l" aria-label={tr('Why Hurtz')}>
        <div>
          <wa-icon name="car-side"></wa-icon>
          <strong>{tr('A car for every plan')}</strong>
          <p>{tr('From economy cars to premium vehicles and vans.')}</p>
        </div>
        <div>
          <wa-icon name="receipt"></wa-icon>
          <strong>{tr('Know the price first')}</strong>
          <p>{tr('Review the full rental quote before confirming.')}</p>
        </div>
        <div>
          <wa-icon name="calendar-check"></wa-icon>
          <strong>{tr('Everything in one place')}</strong>
          <p>{tr('Manage your dates and reservations in your account.')}</p>
        </div>
      </section>
      <section className="wa-stack wa-gap-l">
        <h2>{tr('Choose your category')}</h2>
        <div className="category-grid">
          {categories.map(([category, icon]) => (
            <Link
              key={category}
              className="category-tile wa-stack wa-gap-s"
              to={`/?category=${category}`}
            >
              <wa-icon name={icon}></wa-icon>
              <strong>{tr(category)}</strong>
              {summary.data?.categories
                .filter((item) => item.category === category)
                .map((item) => (
                  <span className="category-price" key={item.currency}>
                    {formatMoney(item.minDailyRate, item.currency)} –{' '}
                    {formatMoney(item.maxDailyRate, item.currency)} {tr('/ day')}
                  </span>
                ))}
              <span>{tr('Explore cars')}</span>
            </Link>
          ))}
        </div>
      </section>
      <section id="how-it-works" className="wa-stack wa-gap-l">
        <h2>{tr('From your plans to the driver’s seat')}</h2>
        <div className="home-steps wa-grid wa-gap-l">
          {steps.map(([icon, title, description]) => (
            <wa-card key={title}>
              <div className="wa-stack wa-gap-m">
                <wa-icon className="feature-icon" name={icon}></wa-icon>
                <h3>{tr(title)}</h3>
                <p className="muted">{tr(description)}</p>
              </div>
            </wa-card>
          ))}
        </div>
      </section>
      <section id="branches" className="wa-stack wa-gap-l">
        <div>
          <h2>{tr('Our branches')}</h2>
          <p className="muted">{tr('Find your pick-up point and its opening hours.')}</p>
        </div>
        {branches.isPending && <LoadingPanel label={tr('Loading branches…')} />}
        {branches.isError && (
          <ErrorPanel error={branches.error} onRetry={() => void branches.refetch()} />
        )}
        {branches.data?.length === 0 && (
          <p className="muted">{tr('No active branches are available.')}</p>
        )}
        <div className="branch-grid wa-grid wa-gap-l">
          {branches.data?.map((branch, index) => (
            <wa-card key={branch.id}>
              <div slot="media" className="branch-photo">
                <img src={branchPhoto(branch.name, index)} alt="" loading="lazy" />
                <span>{tr('Illustrative photograph')}</span>
              </div>
              <div className="wa-stack wa-gap-m">
                <wa-icon className="feature-icon" name="location-dot"></wa-icon>
                <h3>{branch.name}</h3>
                {branch.address && <p>{branch.address}</p>}
                {branch.openingHours !== null ? (
                  <dl className="opening-hours">
                    {weekdays.map((day, index) => {
                      const periods =
                        branch.openingHours?.filter((period) => period.dayOfWeek === index + 1) ??
                        [];
                      return (
                        <div className="wa-split" key={day}>
                          <dt>{tr(day)}</dt>
                          <dd>
                            {periods.length
                              ? periods
                                  .map((period) => `${period.opensAt}–${period.closesAt}`)
                                  .join(', ')
                              : tr('Closed')}
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                ) : (
                  <p className="muted">
                    {tr(
                      'Opening hours are not published. Confirm your pick-up time with the branch.',
                    )}
                  </p>
                )}
                {branch.afterHoursReturnInstructions && (
                  <p className="muted">
                    {localizeBranchInstructions(branch.afterHoursReturnInstructions)}
                  </p>
                )}
                {branch.latitude !== null && branch.longitude !== null && (
                  <a
                    className="wa-button wa-neutral wa-outlined"
                    target="_blank"
                    rel="noreferrer"
                    href={`https://www.google.com/maps/search/?api=1&query=${branch.latitude},${branch.longitude}`}
                  >
                    {tr('Open map')}
                  </a>
                )}
                <Link
                  className="wa-button wa-brand wa-accent"
                  to={`/?branch=${encodeURIComponent(branch.name)}`}
                >
                  {tr('Cars at this branch')}
                </Link>
              </div>
            </wa-card>
          ))}
        </div>
      </section>
      <section id="contact" className="contact-panel wa-split">
        <div>
          <h2>{tr('Let’s plan your next journey')}</h2>
          <p className="muted">
            {tr('Choose your branch and check its opening hours before collecting your car.')}
          </p>
        </div>
        <div className="wa-stack wa-gap-xs">
          <strong className="contact-number">+420 000 000 000</strong>
          <span className="muted">{tr('Demo contact · not an active telephone number')}</span>
          <a href="#branches">{tr('Branches and opening hours')}</a>
        </div>
      </section>
      <section className="home-checklist wa-grid wa-gap-xl">
        <div className="wa-stack wa-gap-m">
          <h2>{tr('Before you collect your car')}</h2>
          <p className="muted">
            {tr(
              'Have your identity document, valid category B driving licence and booking confirmation ready.',
            )}
          </p>
          <p className="muted">
            {tr(
              'Check the deposit, accepted payment methods, driver eligibility and fuel policy with your pick-up branch before arrival.',
            )}
          </p>
        </div>
        <div className="wa-stack wa-gap-s">
          <h2>{tr('Good to know')}</h2>
          <wa-details summary={tr('Can I return to another branch?')}>
            <p>
              {tr(
                'Choose a return branch when booking. The server verifies the route and includes any applicable fee in your quote.',
              )}
            </p>
          </wa-details>
          <wa-details summary={tr('Where can I manage my booking?')}>
            <p>
              {tr(
                'Sign in and open My reservations to see your dates, billing and available changes.',
              )}
            </p>
          </wa-details>
        </div>
      </section>
    </div>
  );
}
