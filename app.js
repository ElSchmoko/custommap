'use strict';

const DEFAULT_CATEGORIES = {
    'sozialeberatung': { label: 'Allgemeine Soziale Beratung', color: '#121212' },
    'integration': { label: 'Integration in Arbeit', color: '#555555' },
    'familienhilfe': { label: 'Kinder-, Jugend- und Familienhilfe', color: '#999999' },
    'frauenhaus': { label: 'Frauenhaus', color: '#E63946' },
    'kleiderkammer': { label: 'Kleiderkammer', color: '#CCCCCC' }
};

const FALLBACK_DATA = [
    { id: 1, lat: 52.5200, lng: 13.4050, name: "Diözesanzentrale", adresse: "Niederwallstraße 8-9, 10117 Berlin", categories: ["sozialeberatung"], desc: "Zentrale Verwaltung." },
    { id: 2, lat: 52.5450, lng: 13.4200, name: "Kleiderkammer Nord", adresse: "Beispielstraße 10, 10437 Berlin", categories: ["kleiderkammer"], desc: "Hilfe vor Ort." }
];

class MapApp {
    constructor() {
        this.activeFilters = new Set();
        this.markers = []; 
        this.activeMarkerData = null;
        this.activeLeafletMarker = null;
        this.geoJsonLayer = null;
        this.locationsData = [];
         
        this.activeParishLayer = null;
        this.activeShadowLayer = null;
        this.hoverShadowLayer = null; // Tracks the temporary hover shadow
        
        this.categories = JSON.parse(localStorage.getItem('map_categories')) || DEFAULT_CATEGORIES;
        localStorage.setItem('map_categories', JSON.stringify(this.categories));

        this.initUI();
        this.initFilters();
        this.initMap(); 
    }

    fetchData() {
        const storedData = localStorage.getItem('map_locations');
        this.locationsData = storedData ? JSON.parse(storedData) : FALLBACK_DATA;
        this.renderMarkers();
    }

    activateParish(layer, zoomToParish = true) {
        // Clean up the hover shadow before officially selecting it
        if (this.hoverShadowLayer) { 
            this.map.removeLayer(this.hoverShadowLayer); 
            this.hoverShadowLayer = null; 
        }

        if (this.activeParishLayer) this.geoJsonLayer.resetStyle(this.activeParishLayer);
        if (this.activeShadowLayer) { this.map.removeLayer(this.activeShadowLayer); this.activeShadowLayer = null; }

        this.activeParishLayer = layer;
        
        layer.setStyle({ fillOpacity: 0, color: '#991b1b', weight: 3 });
        layer.bringToFront();

        this.activeShadowLayer = L.geoJSON(layer.feature, {
            style: { fillColor: '#000', fillOpacity: 1, stroke: false, className: 'active-parish-shadow' },
            pane: 'shadowPane', interactive: false
        }).addTo(this.map);

        if (zoomToParish) {
            this.map.flyToBounds(layer.getBounds(), { padding: [20, 20], duration: 1.0, easeLinearity: 0.25 });
        }
    }

    initMap() {
        const extendedRenderer = L.svg({ padding: 2 });

        // Tighter default zoom set to 10 here! (Adjust minZoom/maxZoom if needed)
        this.map = L.map('leaflet-map', { 
            zoomControl: false, 
            minZoom: 8, 
            maxZoom: 18,
            renderer: extendedRenderer 
        }).setView([52.52, 13.40], 8);

        // BASE MAP TILES (zIndex 200 by default)
        L.tileLayer('https://{s}.basemaps.cartocdn.com/light_nolabels/{z}/{x}/{y}{r}.png', { maxZoom: 20 }).addTo(this.map);

        // LABELS: Placed in a custom pane between the base map and the curtains (zIndex 250)
        this.map.createPane('labelsPane');
        this.map.getPane('labelsPane').style.zIndex = 250;
        this.map.getPane('labelsPane').style.pointerEvents = 'none';
        this.map.getPane('labelsPane').style.opacity = '0';
        this.map.getPane('labelsPane').style.transition = 'opacity 0.4s ease';

        L.tileLayer('https://{s}.basemaps.cartocdn.com/light_only_labels/{z}/{x}/{y}{r}.png', { 
            pane: 'labelsPane',
            maxZoom: 20
        }).addTo(this.map);

        // Zoom Listener
        this.map.on('zoomend', () => {
            const isZoomed = this.map.getZoom() >= 14;
            this.map.getPane('labelsPane').style.opacity = isZoomed ? '1' : '0';
            
            if (this.geoJsonLayer) {
                this.geoJsonLayer.eachLayer(layer => {
                    if (this.activeParishLayer !== layer) {
                        this.geoJsonLayer.resetStyle(layer); 
                    }
                });
            }
        });

        // MASK PANES
        this.map.createPane('globalMaskPane');
        this.map.getPane('globalMaskPane').style.zIndex = 390;
        this.map.getPane('globalMaskPane').style.pointerEvents = 'none';

        this.map.createPane('shadowPane');
        this.map.getPane('shadowPane').style.zIndex = 395; 
        this.map.getPane('shadowPane').style.pointerEvents = 'none';

        // TURF.JS WORLD MASK
        if (typeof GEOJSON_DATA !== 'undefined' && GEOJSON_DATA.features.length > 0) {
            let unifiedBistum = GEOJSON_DATA.features[0];
            for (let i = 1; i < GEOJSON_DATA.features.length; i++) {
                unifiedBistum = turf.union(unifiedBistum, GEOJSON_DATA.features[i]);
            }
            const worldMask = turf.mask(unifiedBistum);

            L.geoJSON(worldMask, {
                style: { fillColor: '#ffffff', fillOpacity: 1, stroke: false },
                interactive: false, pane: 'globalMaskPane'
            }).addTo(this.map);
            
            L.geoJSON(unifiedBistum, {
                style: { fillColor: '#000', fillOpacity: 1, stroke: false, className: 'neumorphic-shadow-layer' },
                interactive: false, pane: 'shadowPane'
            }).addTo(this.map);
        }

        // INNER DISTRICTS (THE CURTAINS)
        if (typeof GEOJSON_DATA !== 'undefined') {
            this.geoJsonLayer = L.geoJSON(GEOJSON_DATA, {
                style: () => {
                    const isZoomed = this.map.getZoom() >= 14;
                    return { 
                        color: '#e2e8f0', weight: 1.5, fillColor: '#ffffff', 
                        fillOpacity: isZoomed ? 0 : 1, className: 'pfarrei-layer' 
                    };
                },
                onEachFeature: (feature, layer) => {
                    const name = feature.properties.name || "Pfarrei"; 
                    layer.bindPopup(`<div><strong>${name}</strong><br><small>Pfarrei</small></div>`);
                    
                    // NEW: Full identical hover state
                    layer.on('mouseover', () => { 
                        if (this.activeParishLayer !== layer) { 
                            layer.setStyle({ fillOpacity: 0, color: '#991b1b', weight: 3 });
                            layer.bringToFront();

                            this.hoverShadowLayer = L.geoJSON(layer.feature, {
                                style: { fillColor: '#000', fillOpacity: 1, stroke: false, className: 'active-parish-shadow' },
                                pane: 'shadowPane', interactive: false
                            }).addTo(this.map);
                        } 
                    });
                    
                    layer.on('mouseout', () => { 
                        if (this.activeParishLayer !== layer) { 
                            this.geoJsonLayer.resetStyle(layer); 
                            if (this.hoverShadowLayer) {
                                this.map.removeLayer(this.hoverShadowLayer);
                                this.hoverShadowLayer = null;
                            }
                        } 
                    });

                    layer.on('click', () => this.activateParish(layer, true));
                }
            }).addTo(this.map);

            // Replaced fitBounds with just bounding box restriction for custom setView tracking
            const initialBounds = this.geoJsonLayer.getBounds();
            this.map.setMaxBounds(initialBounds.pad(0.1));
        }

        this.map.on('move', () => this.positionInfoCard());
        this.fetchData();
    }

    initFilters() {
        const container = document.getElementById('filter-container');
        container.innerHTML = '';
        const allBtn = document.createElement('div');
        allBtn.className = 'tag-pill active';
        allBtn.innerHTML = 'Alle Standorte';
        allBtn.onclick = () => this.filterData('all', allBtn);
        container.appendChild(allBtn);

        Object.entries(this.categories).forEach(([key, cat]) => {
            const btn = document.createElement('div');
            btn.className = 'tag-pill';
            btn.innerHTML = `<span class="legend-dot" style="background:${cat.color}"></span> ${cat.label}`;
            btn.onclick = (e) => this.filterData(key, e.currentTarget);
            container.appendChild(btn);
        });
    }

    filterData(key, btn) {
        if (key === 'all') {
            this.activeFilters.clear();
            document.querySelectorAll('.tag-pill').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
        } else {
            const allBtn = document.querySelector('.tag-pill:first-child');
            btn.classList.toggle('active');
            if (btn.classList.contains('active')) this.activeFilters.add(key);
            else this.activeFilters.delete(key);
            if (this.activeFilters.size > 0) allBtn.classList.remove('active');
            else allBtn.classList.add('active');
        }
        this.renderMarkers();
        this.closeCard();
    }

    renderMarkers() {
        this.markers.forEach(m => this.map.removeLayer(m));
        this.markers = [];
        this.locationsData.forEach(loc => {
            const hasCategory = this.activeFilters.size === 0 || (loc.categories && loc.categories.some(c => this.activeFilters.has(c)));
            if (hasCategory) this.createMarker(loc);
        });
    }

    createMarker(loc) {
        const color = loc.categories && this.categories[loc.categories[0]] ? this.categories[loc.categories[0]].color : '#991b1b';
        const icon = L.divIcon({
            className: 'custom-leaflet-marker',
            html: `<div class="custom-marker" style="width:20px; height:20px;">
                     <div style="width: 8px; height: 8px; background: ${color}; border-radius: 50%;"></div>
                   </div>`,
            iconSize: [20, 20], iconAnchor: [10, 10]
        });

        const marker = L.marker([loc.lat, loc.lng], { icon: icon }).addTo(this.map);
        marker.on('click', () => this.showInfoCard(loc, marker));
        this.markers.push(marker);
    }

    showInfoCard(data, leafletMarker) {
        this.activeMarkerData = data;
        this.activeLeafletMarker = leafletMarker;

        if (this.geoJsonLayer) {
            const pt = turf.point([data.lng, data.lat]); 
            let foundLayer = null;
            this.geoJsonLayer.eachLayer(layer => {
                if ((layer.feature.geometry.type === 'Polygon' || layer.feature.geometry.type === 'MultiPolygon') && turf.booleanPointInPolygon(pt, layer.feature)) {
                    foundLayer = layer;
                }
            });
            if (foundLayer && this.activeParishLayer !== foundLayer) {
                this.activateParish(foundLayer, false);
            }
        }

        this.map.flyTo([data.lat, data.lng], 15, { duration: 0.8 });

        document.getElementById('card-title').innerHTML = `${data.name} <span style="cursor:pointer; margin-left:6px; font-size: 13px; color: var(--text-muted);" onclick="app.manageLocation('${data.id}')" title="Standort bearbeiten">⚙️</span>`;
        
        let url = data.gmapsLink && !data.gmapsLink.includes('intent://') ? data.gmapsLink : `http://maps.google.com/?q=${data.lat},${data.lng}`;
        document.getElementById('card-desc').innerHTML = `${data.adresse ? `<b>${data.adresse}</b><br><br>` : ''}${data.desc || ''}<br><br><a href="${url}" target="_blank" style="color: var(--accent-red); font-weight: 700; text-decoration: underline;">Auf Google Maps öffnen</a>`;
        
        const list = document.getElementById('card-categories-list');
        list.innerHTML = '';
        (data.categories || []).forEach(c => {
            if (this.categories[c]) {
                const li = document.createElement('li');
                li.className = 'popup-tag';
                li.textContent = this.categories[c].label;
                li.style.color = this.categories[c].color;
                li.style.background = `${this.categories[c].color}1A`; 
                list.appendChild(li);
            }
        });

        document.getElementById('info-card').classList.add('active');
        this.positionInfoCard();
    }

    manageLocation(id) { window.location.href = `admin.html?edit=${id}`; }

    positionInfoCard() {
        if (!this.activeLeafletMarker || window.innerWidth <= 768) return;
        const point = this.map.latLngToContainerPoint(this.activeLeafletMarker.getLatLng());
        const card = document.getElementById('info-card');
        let leftPos = point.x + 15;
        if (leftPos + 300 > window.innerWidth) leftPos = point.x - 295;
        card.style.top = `${point.y + 15}px`;
        card.style.left = `${leftPos}px`;
    }

    closeCard() {
        document.getElementById('info-card').classList.remove('active');
        this.activeMarkerData = null;
        this.activeLeafletMarker = null;
    }

    initUI() {
        const sidebar = document.getElementById('sidebar');
        const btnToggle = document.getElementById('btn-toggle-sidebar');
        
        btnToggle.onclick = () => { sidebar.classList.remove('collapsed'); btnToggle.classList.add('hidden'); };
        document.getElementById('btn-minimize-sidebar').onclick = () => { sidebar.classList.add('collapsed'); btnToggle.classList.remove('hidden'); };
        document.getElementById('btn-close-card').onclick = () => this.closeCard();
        
        document.getElementById('btn-zoom-in').onclick = () => this.map.zoomIn();
        document.getElementById('btn-zoom-out').onclick = () => this.map.zoomOut();
        document.getElementById('btn-reset').onclick = () => {
            if (this.geoJsonLayer) {
                // Return to our custom default zoom and bounds
                this.map.flyToBounds(this.geoJsonLayer.getBounds(), { duration: 0.8, padding: [20, 20] });
                
                if (this.activeParishLayer) {
                    const prevLayer = this.activeParishLayer;
                    this.activeParishLayer = null; 
                    this.geoJsonLayer.resetStyle(prevLayer);
                }
                if (this.activeShadowLayer) { this.map.removeLayer(this.activeShadowLayer); this.activeShadowLayer = null; }
            }
            this.closeCard();
        };

        window.addEventListener('resize', () => this.positionInfoCard());
        document.getElementById('leaflet-map').addEventListener('click', (e) => {
            if (e.target.id === 'leaflet-map' || e.target.classList.contains('leaflet-container')) this.closeCard();
        });
    }
}

const app = new MapApp();
