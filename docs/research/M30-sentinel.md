# M30 Sentinel-2 historical layers

The pipeline entry point `hcm_pipeline.sentinel.historical_layer(http, bounds, year, output)` writes a three-band, byte, EPSG:3857 Cloud Optimized GeoTIFF to the supplied path and returns its UTC acquisition date. Pass an HTTPX client and WGS84 city bounds. Earth Search serves the public `sentinel-2-l2a` collection without credentials. A loopback client base URL selects the test catalogue.

The search covers June through August north of the equator and the January, February and December dates of the requested calendar year in the south. It follows search pages before grouping tiles by day. The output grid measures 10 ground metres per pixel at the city's centre. On that grid SCL classes 3, 8, 9 and 10 count as shadow or cloud. Classes 0 and 1 leave a coverage gap. Overlapping tiles contribute their best classified pixel, with item ID breaking ties. A day must cover the whole window and have strictly less than 5% cloud. The lowest city cloud fraction wins, then the earliest date.

The compositor reads B04, B03 and B02 from the same tile at each pixel. After applying asset scale and offset, the fixed black and white points are 0 and 0.30 surface reflectance. The output carries the acquisition date, the source label **Copernicus Sentinel-2 (ESA)**, layer rights **CC-BY-4.0** and the credit **Contains modified Copernicus Sentinel data** followed by the year. A failed search or render leaves any previous output in place.

Pipeline scenarios S-P35-HAPPY and S-P35-BAD use a loopback STAC catalogue and synthetic raster assets.

## Import and publication

Imagery → Find → Import Sentinel-2 offers one button per year from 2015 to the current year, including for cities without USGS access. The city editor callable `imagery.sentinelImport` and the autumn imagery tick share one `sentinel-import` job per city and year. The ordinary budget guard, daily allowance and local worker choice apply. A repeated request opens the existing version, including a failed job whose details are available for review.

The tick requests the current calendar year in September through November in the northern hemisphere and March through May in the southern hemisphere. The compositor selects among summer acquisitions available at import time. The shared export, pyramid and registration steps carry its dated raster through publication. The layer ID is `sentinel-2-YYYY-MM-DD` and both labels are `Sentinel-2, YYYY-MM-DD`. Setup → Sources describes the free, account-free imagery.
