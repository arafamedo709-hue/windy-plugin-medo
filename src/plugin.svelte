<div class="plugin__mobile-header">{title}</div>
<section class="plugin__content" dir="rtl" lang="ar">
    <div
        class="plugin__title plugin__title--chevron-back"
        on:click={() => bcast.emit('rqstOpen', 'menu')}
    >
        {title}
    </div>

    <p class="intro">
        أرقام السحب والمطر لمكانك الحالي من نموذج ECMWF IFS HRES بدقة 9 كم.
        تقدر كمان تدوس على أي مكان في الخريطة لعرض أرقامه.
    </p>

    <div class="centered m-15">
        <button
            class="button button--variant-orange"
            class:button--loading={loading}
            on:click={locateMe}
            disabled={loading}
        >
            📍 حدّد مكاني وحدّث الأرقام
        </button>
    </div>

    {#if status}
        <p class="status">{status}</p>
    {/if}

    {#if error}
        <div class="error-box">
            <strong>حصلت مشكلة:</strong>
            {error}
            <br />
            اسمح بالموقع من المتصفح أو تطبيق Windy، وبعدين دوس الزر تاني.
        </div>
    {/if}

    {#if result}
        <div class="place">
            <div class="place-name">{placeName || 'المكان المحدد'}</div>
            <div class="coords" dir="ltr">
                {result.lat.toFixed(4)}, {result.lon.toFixed(4)}
            </div>
            <div class="time">وقت التوقع: {result.timeLabel}</div>
        </div>

        <div class="total-card">
            <span>السحب الكلية</span>
            <strong>{formatPercent(result.total)}</strong>
            <div class="bar"><i style="width: {clampPercent(result.total)}%"></i></div>
        </div>

        <div class="grid">
            <div class="card">
                <span>☁️ سحب عالية</span>
                <strong>{formatPercent(result.high)}</strong>
                <div class="bar"><i style="width: {clampPercent(result.high)}%"></i></div>
            </div>
            <div class="card">
                <span>🌥️ سحب متوسطة</span>
                <strong>{formatPercent(result.mid)}</strong>
                <div class="bar"><i style="width: {clampPercent(result.mid)}%"></i></div>
            </div>
            <div class="card">
                <span>🌫️ سحب منخفضة</span>
                <strong>{formatPercent(result.low)}</strong>
                <div class="bar"><i style="width: {clampPercent(result.low)}%"></i></div>
            </div>
            <div class="card rain">
                <span>🌧️ المطر</span>
                <strong>{formatRain(result.rain)}</strong>
                <small>مجموع الساعة السابقة لوقت التوقع</small>
            </div>
        </div>

        <p class="note">
            ملحوظة: السحب العالية والمتوسطة والمنخفضة ممكن تتداخل، فمجموعها مش لازم
            يساوي السحب الكلية.
        </p>
    {/if}

    <p class="source">
        الموقع من Windy GPS، والأرقام من ECMWF عبر Open-Meteo. دي أرقام توقع من
        النموذج، مش رادار مطر مباشر.
    </p>
</section>

<script lang="ts">
    import bcast from '@windy/broadcast';
    import { getGPSlocation } from '@windy/geolocation';
    import { map, markers } from '@windy/map';
    import * as reverse from '@windy/reverseName';
    import { singleclick } from '@windy/singleclick';
    import { isValidLatLonObj } from '@windy/utils';

    import { onDestroy, onMount } from 'svelte';

    import config from './pluginConfig';

    import type { LatLon } from '@windy/interfaces.d';

    type Result = {
        lat: number;
        lon: number;
        timeLabel: string;
        total: number | null;
        high: number | null;
        mid: number | null;
        low: number | null;
        rain: number | null;
    };

    type OpenMeteoResponse = {
        timezone?: string;
        hourly?: {
            time?: string[];
            cloud_cover?: Array<number | null>;
            cloud_cover_high?: Array<number | null>;
            cloud_cover_mid?: Array<number | null>;
            cloud_cover_low?: Array<number | null>;
            precipitation?: Array<number | null>;
        };
        reason?: string;
    };

    const { title, name } = config;

    let loading = false;
    let status = '';
    let error = '';
    let result: Result | null = null;
    let placeName = '';
    let marker: L.Marker | null = null;
    let requestId = 0;

    const clampPercent = (value: number | null): number =>
        value === null || !Number.isFinite(value) ? 0 : Math.max(0, Math.min(100, value));

    const formatPercent = (value: number | null): string =>
        value === null || !Number.isFinite(value) ? '—' : `${Math.round(value)}%`;

    const formatRain = (value: number | null): string =>
        value === null || !Number.isFinite(value) ? '—' : `${value.toFixed(1)} مم`;

    const valueAt = (
        values: Array<number | null> | undefined,
        index: number,
    ): number | null => {
        const value = values?.[index];
        return typeof value === 'number' && Number.isFinite(value) ? value : null;
    };

    const nearestHourIndex = (times: string[]): number => {
        const now = Date.now();
        let best = 0;
        let bestDiff = Number.POSITIVE_INFINITY;

        times.forEach((time, index) => {
            const diff = Math.abs(new Date(time).getTime() - now);
            if (diff < bestDiff) {
                best = index;
                bestDiff = diff;
            }
        });

        return best;
    };

    const showMarker = ({ lat, lon }: LatLon) => {
        if (marker) {
            marker.remove();
        }
        marker = new L.Marker(
            { lat, lng: lon },
            { icon: markers.myLocationIcon },
        ).addTo(map);
    };

    const loadNumbers = async ({ lat, lon }: LatLon, label: string) => {
        const id = ++requestId;
        loading = true;
        error = '';
        status = 'بجيب أرقام السحب والمطر…';
        placeName = label;
        showMarker({ lat, lon });

        try {
            const params = new URLSearchParams({
                latitude: String(lat),
                longitude: String(lon),
                hourly:
                    'cloud_cover,cloud_cover_high,cloud_cover_mid,cloud_cover_low,precipitation',
                forecast_days: '2',
                timezone: 'auto',
            });

            const response = await fetch(
                `https://api.open-meteo.com/v1/ecmwf?${params.toString()}`,
            );
            const data = (await response.json()) as OpenMeteoResponse;

            if (!response.ok || !data.hourly?.time?.length) {
                throw new Error(data.reason || 'خدمة ECMWF لم ترجع بيانات.');
            }

            const index = nearestHourIndex(data.hourly.time);
            const forecastTime = new Date(data.hourly.time[index]);

            if (id !== requestId) {
                return;
            }

            result = {
                lat,
                lon,
                timeLabel: forecastTime.toLocaleString('ar-EG', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                    hour: 'numeric',
                    minute: '2-digit',
                }),
                total: valueAt(data.hourly.cloud_cover, index),
                high: valueAt(data.hourly.cloud_cover_high, index),
                mid: valueAt(data.hourly.cloud_cover_mid, index),
                low: valueAt(data.hourly.cloud_cover_low, index),
                rain: valueAt(data.hourly.precipitation, index),
            };
            status = 'تم تحديث الأرقام ✅';

            reverse
                .get({ lat, lon })
                .then(({ name: reverseName }) => {
                    if (id === requestId && reverseName) {
                        placeName = reverseName;
                    }
                })
                .catch(() => undefined);
        } catch (e) {
            if (id === requestId) {
                error = e instanceof Error ? e.message : 'تعذر جلب البيانات.';
                status = '';
            }
        } finally {
            if (id === requestId) {
                loading = false;
            }
        }
    };

    const locateMe = async () => {
        loading = true;
        error = '';
        status = 'بحدد مكانك الحالي…';

        try {
            const loc = await getGPSlocation();
            const zoom = Math.max(8, map.getZoom());
            map.setView([loc.lat, loc.lon], zoom, { animate: true });
            await loadNumbers(loc, 'مكانك الحالي');
        } catch (e) {
            loading = false;
            status = '';
            error =
                e instanceof Error
                    ? e.message
                    : 'تعذر تحديد الموقع. اسمح بالموقع ثم حاول مرة أخرى.';
        }
    };

    const onMapClick = (loc: LatLon) => {
        if (isValidLatLonObj(loc)) {
            void loadNumbers(loc, 'المكان المحدد على الخريطة');
        }
    };

    export const onopen = (location?: LatLon) => {
        if (isValidLatLonObj(location)) {
            void loadNumbers(location, 'المكان المحدد');
        } else {
            void locateMe();
        }
    };

    onMount(() => {
        singleclick.on(name, onMapClick);
    });

    onDestroy(() => {
        singleclick.off(name, onMapClick);
        if (marker) {
            marker.remove();
            marker = null;
        }
    });
</script>

<style lang="less">
    .intro,
    .status,
    .note,
    .source {
        line-height: 1.8;
    }

    .status {
        text-align: center;
        opacity: 0.9;
    }

    .error-box {
        padding: 12px;
        border-radius: 10px;
        background: rgba(255, 80, 80, 0.16);
        line-height: 1.7;
    }

    .place {
        margin: 18px 0 12px;
        text-align: center;
    }

    .place-name {
        font-size: 22px;
        font-weight: 700;
    }

    .coords,
    .time {
        opacity: 0.8;
        margin-top: 4px;
    }

    .total-card,
    .card {
        border-radius: 14px;
        padding: 16px;
        background: rgba(255, 255, 255, 0.1);
    }

    .total-card {
        text-align: center;
        margin-bottom: 12px;

        span {
            display: block;
            font-size: 17px;
        }

        strong {
            display: block;
            font-size: 52px;
            line-height: 1.15;
        }
    }

    .grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
    }

    .card {
        span {
            display: block;
            min-height: 24px;
        }

        strong {
            display: block;
            font-size: 34px;
            line-height: 1.25;
        }

        small {
            display: block;
            opacity: 0.75;
            line-height: 1.5;
        }
    }

    .bar {
        height: 8px;
        margin-top: 10px;
        overflow: hidden;
        border-radius: 99px;
        background: rgba(255, 255, 255, 0.18);

        i {
            display: block;
            height: 100%;
            border-radius: inherit;
            background: #53b7ff;
        }
    }

    .rain strong {
        color: #65c7ff;
    }

    .source {
        margin-top: 24px;
        opacity: 0.75;
        font-size: 13px;
    }
</style>
