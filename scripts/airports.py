"""Name and location of every airport the map shows.

BTS flight rows carry airport codes but no coordinates, so we list them here
by hand instead of downloading a full airport database. Coordinates are the
airport reference point in decimal degrees. As a typo check, we compared
miles_to_sfo() for every airport with the BTS "Distance" column of its
SFO flights (June 2026). All were within 15 miles.
"""

# code: (city label for the page, latitude, longitude)
AIRPORTS = {
    "SFO": ("San Francisco", 37.6213, -122.3790),
    "ABQ": ("Albuquerque", 35.0402, -106.6092),
    "ACV": ("Arcata/Eureka", 40.9781, -124.1086),
    "ANC": ("Anchorage", 61.1743, -149.9963),
    "ASE": ("Aspen", 39.2232, -106.8688),
    "ATL": ("Atlanta", 33.6407, -84.4277),
    "AUS": ("Austin", 30.1975, -97.6664),
    "BFL": ("Bakersfield", 35.4336, -119.0568),
    "BNA": ("Nashville", 36.1245, -86.6782),
    "BOI": ("Boise", 43.5644, -116.2228),
    "BOS": ("Boston", 42.3656, -71.0096),
    "BUR": ("Burbank", 34.2007, -118.3585),
    "BWI": ("Baltimore", 39.1754, -76.6683),
    "BZN": ("Bozeman", 45.7775, -111.1530),
    "CLE": ("Cleveland", 41.4117, -81.8498),
    "CLT": ("Charlotte", 35.2144, -80.9473),
    "CMH": ("Columbus", 39.9980, -82.8919),
    "DCA": ("Washington Reagan", 38.8512, -77.0402),
    "DEN": ("Denver", 39.8561, -104.6737),
    "DFW": ("Dallas/Fort Worth", 32.8998, -97.0403),
    "DTW": ("Detroit", 42.2162, -83.3554),
    "EUG": ("Eugene", 44.1246, -123.2190),
    "EWR": ("Newark", 40.6895, -74.1745),
    "FAT": ("Fresno", 36.7762, -119.7181),
    "FLL": ("Fort Lauderdale", 26.0742, -80.1506),
    "GEG": ("Spokane", 47.6199, -117.5338),
    "HNL": ("Honolulu", 21.3187, -157.9225),
    "IAD": ("Washington Dulles", 38.9531, -77.4565),
    "IAH": ("Houston Intercontinental", 29.9902, -95.3368),
    "IND": ("Indianapolis", 39.7173, -86.2944),
    "JAC": ("Jackson Hole", 43.6073, -110.7377),
    "JFK": ("New York JFK", 40.6413, -73.7781),
    "KOA": ("Kona", 19.7388, -156.0456),
    "LAS": ("Las Vegas", 36.0840, -115.1537),
    "LAX": ("Los Angeles", 33.9416, -118.4085),
    "LIH": ("Lihue, Kauai", 21.9760, -159.3390),
    "MCI": ("Kansas City", 39.2976, -94.7139),
    "MCO": ("Orlando", 28.4312, -81.3081),
    "MDW": ("Chicago Midway", 41.7868, -87.7522),
    "MFR": ("Medford", 42.3742, -122.8735),
    "MIA": ("Miami", 25.7959, -80.2870),
    "MRY": ("Monterey", 36.5870, -121.8430),
    "MSP": ("Minneapolis", 44.8848, -93.2223),
    "MSY": ("New Orleans", 29.9934, -90.2580),
    "OGG": ("Kahului, Maui", 20.8986, -156.4305),
    "OMA": ("Omaha", 41.3032, -95.8941),
    "ONT": ("Ontario, CA", 34.0560, -117.6012),
    "ORD": ("Chicago O'Hare", 41.9742, -87.9073),
    "OTH": ("North Bend/Coos Bay", 43.4171, -124.2460),
    "PDX": ("Portland", 45.5898, -122.5951),
    "PHL": ("Philadelphia", 39.8744, -75.2424),
    "PHX": ("Phoenix", 33.4342, -112.0116),
    "PIT": ("Pittsburgh", 40.4915, -80.2329),
    "PSC": ("Pasco", 46.2647, -119.1190),
    "PSP": ("Palm Springs", 33.8303, -116.5067),
    "RDD": ("Redding", 40.5090, -122.2934),
    "RDM": ("Redmond/Bend", 44.2541, -121.1500),
    "RDU": ("Raleigh-Durham", 35.8801, -78.7880),
    "RNO": ("Reno", 39.4991, -119.7681),
    "SAN": ("San Diego", 32.7338, -117.1933),
    "SAT": ("San Antonio", 29.5337, -98.4698),
    "SBA": ("Santa Barbara", 34.4262, -119.8404),
    "SBP": ("San Luis Obispo", 35.2368, -120.6424),
    "SEA": ("Seattle", 47.4502, -122.3088),
    "SLC": ("Salt Lake City", 40.7899, -111.9791),
    "SMF": ("Sacramento", 38.6954, -121.5908),
    "SNA": ("Orange County", 33.6762, -117.8675),
    "STL": ("St. Louis", 38.7487, -90.3700),
    "TPA": ("Tampa", 27.9755, -82.5332),
    "TUS": ("Tucson", 32.1161, -110.9410),
}


def miles_between(lat1, lon1, lat2, lon2):
    """Great-circle distance in statute miles (haversine formula)."""
    from math import asin, cos, radians, sin, sqrt
    lat1, lon1, lat2, lon2 = map(radians, (lat1, lon1, lat2, lon2))
    h = sin((lat2 - lat1) / 2) ** 2 + cos(lat1) * cos(lat2) * sin((lon2 - lon1) / 2) ** 2
    return 2 * 3958.8 * asin(sqrt(h))


def miles_to_sfo(code):
    _, lat, lon = AIRPORTS[code]
    _, sfo_lat, sfo_lon = AIRPORTS["SFO"]
    return miles_between(lat, lon, sfo_lat, sfo_lon)
