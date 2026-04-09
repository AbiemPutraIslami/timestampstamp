// Elements
const photoUpload = document.getElementById('photoUpload');
const exportArea = document.getElementById('exportArea');
const bgImage = document.getElementById('bgImage');

// Controls
const manualTimeToggle = document.getElementById('manualTimeToggle');
const manualTimeInput = document.getElementById('manualTimeInput');
const addressInput = document.getElementById('addressInput');
const bearingInput = document.getElementById('bearingInput');
const altitudeInput = document.getElementById('altitudeInput');
const speedInput = document.getElementById('speedInput');
const indexInput = document.getElementById('indexInput');
const getLocationBtn = document.getElementById('getLocationBtn');
const downloadBtn = document.getElementById('downloadBtn');

// Overlay Elements
const overlayTime = document.getElementById('overlayTime');
const overlayBearing = document.getElementById('overlayBearing');
const overlayAddress = document.getElementById('overlayAddress');
const overlayAltitude = document.getElementById('overlayAltitude');
const overlaySpeed = document.getElementById('overlaySpeed');
const overlayIndex = document.getElementById('overlayIndex');

// State
let isManualTime = false;
let clockInterval;
let selectionMap, miniMap;
let markerSel, markerMini;

// ---- INITIALIZE APP ----
function init() {
    initMaps();
    initClock();
    setupDynamicSizing();
}

function setupDynamicSizing() {
    const photoFrame = document.getElementById('photoFrame');
    const resizeObserver = new ResizeObserver(entries => {
        for (let entry of entries) {
            const frameWidth = entry.contentRect.width;
            if (frameWidth > 0) {
                // Skala font proporsional: 2.5% dari lebar bingkai
                // Artinya semakin lebar/sempit foto (apapun rasionya), teks menyesuaikan
                const fontSize = Math.max(8, frameWidth * 0.025);
                photoFrame.style.fontSize = `${fontSize}px`;
            }
        }
    });
    resizeObserver.observe(photoFrame);
}

// ---- BACKGROUND UPLOAD ----
photoUpload.addEventListener('change', function(e) {
    const file = e.target.files[0];
    if (file) {
        const reader = new FileReader();
        reader.onload = function(event) {
            bgImage.src = event.target.result;
            bgImage.style.display = 'block';
            exportArea.classList.add('has-image');
        }
        reader.readAsDataURL(file);
    }
});

// ---- TIME LOGIC ----
function formatOverlayTime(date) {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Ags', 'Sep', 'Okt', 'Nov', 'Des'];
    const d = date.getDate().toString().padStart(2, '0');
    const m = months[date.getMonth()];
    const y = date.getFullYear();
    const hr = date.getHours().toString().padStart(2, '0');
    const min = date.getMinutes().toString().padStart(2, '0');
    const sec = date.getSeconds().toString().padStart(2, '0');
    
    // Example: "20 Mei 2022 14.09.07"
    return `${d} ${m} ${y} ${hr}.${min}.${sec}`;
}

function initClock() {
    clearInterval(clockInterval);
    clockInterval = setInterval(() => {
        if (!isManualTime) {
            overlayTime.innerHTML = formatOverlayTime(new Date());
        }
    }, 1000);
    overlayTime.innerHTML = formatOverlayTime(new Date());
}

manualTimeToggle.addEventListener('change', (e) => {
    isManualTime = e.target.checked;
    if (isManualTime) {
        clearInterval(clockInterval);
        manualTimeInput.style.display = 'block';
        // Set local now
        const now = new Date();
        const tzoffset = now.getTimezoneOffset() * 60000; 
        const localISOTime = (new Date(now.getTime() - tzoffset)).toISOString().slice(0, 19);
        manualTimeInput.value = localISOTime;
    } else {
        manualTimeInput.style.display = 'none';
        initClock();
    }
});

manualTimeInput.addEventListener('input', (e) => {
    if(!e.target.value) return;
    const date = new Date(e.target.value);
    overlayTime.innerHTML = formatOverlayTime(date);
});


// ---- BINDINGS FOR TEXT METADATA ----
function bindInputToOverlay(inputEl, overlayEl, formatter = null) {
    inputEl.addEventListener('input', (e) => {
        let val = e.target.value;
        if(formatter) val = formatter(val);
        overlayEl.innerHTML = val;
    });
}

bindInputToOverlay(bearingInput, overlayBearing);
bindInputToOverlay(altitudeInput, overlayAltitude);
bindInputToOverlay(speedInput, overlaySpeed);
bindInputToOverlay(indexInput, overlayIndex);
bindInputToOverlay(addressInput, overlayAddress, val => val.replace(/\n/g, '<br>'));


// ---- MAP & NOMINATIM REVERSE GEOCODING ----
function initMaps() {
    // Standard map styles
    const defaultLoc = [-8.1724, 113.7144]; // Focus on Jember as fallback
    
    // Selection Map
    selectionMap = L.map('selectionMap').setView(defaultLoc, 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: 'OSM',
        maxZoom: 19
    }).addTo(selectionMap);
    markerSel = L.marker(defaultLoc, {draggable: true}).addTo(selectionMap);

    // Minimap (In canvas) - using OSM tiles since it supports CORS beautifully (important for html2canvas)
    miniMap = L.map('miniMap', {
        zoomControl: false, 
        attributionControl: false,
        dragging: false,
        keyboard: false,
        scrollWheelZoom: false,
        doubleClickZoom: false
    }).setView(defaultLoc, 14);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        crossOrigin: true // very important for html2canvas
    }).addTo(miniMap);
    markerMini = L.marker(defaultLoc).addTo(miniMap);

    // Sync locations on pin move
    selectionMap.on('click', (e) => {
        movePin(e.latlng.lat, e.latlng.lng);
    });
    markerSel.on('dragend', (e) => {
        const pos = markerSel.getLatLng();
        movePin(pos.lat, pos.lng);
    });
    
    // Trigger initial fake fetch
    movePin(defaultLoc[0], defaultLoc[1]);
}

let geocodeTimer;
function movePin(lat, lng) {
    const latlng = [lat, lng];
    markerSel.setLatLng(latlng);
    selectionMap.setView(latlng, selectionMap.getZoom());

    markerMini.setLatLng(latlng);
    miniMap.setView(latlng, miniMap.getZoom());

    addressInput.value = `Mengambil alamat...\nLat: ${lat.toFixed(5)}\nLng: ${lng.toFixed(5)}`;
    addressInput.dispatchEvent(new Event('input')); // trigger update

    // Debounce nominatim request
    clearTimeout(geocodeTimer);
    geocodeTimer = setTimeout(() => fetchAddress(lat, lng), 1000);
}

async function fetchAddress(lat, lng) {
    try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`;
        const res = await fetch(url, {
            headers: {'Accept-Language': 'id-ID,id'} // request indonesian address
        });
        const data = await res.json();
        
        if (data && data.address) {
            const ad = data.address;
            const jalan = ad.road ? ad.road : (ad.neighbourhood || 'Jalan Tanpa Nama');
            const kecamatan = ad.village || ad.suburb || ad.city_district || 'Kecamatan Tidak Diketahui';
            const kota = ad.city || ad.county || ad.state_district || 'Kota/Kabuapten Tidak Diketahui';
            const provinsi = ad.state || 'Provinsi Tidak Diketahui';

            const formatBody = `${jalan}\n${kecamatan}\n${kota}\n${provinsi}`;
            addressInput.value = formatBody;
            addressInput.dispatchEvent(new Event('input'));
        }
    } catch (e) {
        addressInput.value = `Koordinat:\nLat: ${lat.toFixed(5)}\nLng: ${lng.toFixed(5)}\n(Gagal Fetch Alamat)`;
        addressInput.dispatchEvent(new Event('input'));
    }
}

getLocationBtn.addEventListener('click', () => {
    getLocationBtn.textContent = "⚙️ Mendeteksi...";
    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                movePin(pos.coords.latitude, pos.coords.longitude);
                getLocationBtn.textContent = "📍 Deteksi Lokasi Saat Ini";
            },
            () => {
                alert("Gagal mendeteksi lokasi atau izin ditolak.");
                getLocationBtn.textContent = "📍 Deteksi Lokasi Saat Ini";
            }
        );
    } else {
        alert("Browser tidak mendukung geolokasi.");
        getLocationBtn.textContent = "📍 Deteksi Lokasi Saat Ini";
    }
});


// ---- HTML2CANVAS GENERATOR ----
downloadBtn.addEventListener('click', () => {
    // Ensure image is uploaded
    if (!exportArea.classList.contains('has-image')) {
        alert("Harap unggah foto latar belakang terlebih dahulu!");
        // return; 
        // Note: Actually, we can generate it even without photo to test, but let's warn heavily
    }

    const originalText = downloadBtn.textContent;
    downloadBtn.textContent = "Memproses...";
    downloadBtn.disabled = true;

    // Small hack to ensure Leaflet map tiles inside minimap are fully rendered by triggering resize
    miniMap.invalidateSize();
    
    setTimeout(() => {
        // Hitung skala dinamis agar output gambar seukuran (resolusi penuh) foto asli
        let captureScale = 2; // Default jika gagal
        if (bgImage && bgImage.naturalWidth) {
            const frameWidth = document.getElementById('photoFrame').offsetWidth;
            // Misal: gambar 4000px, bingkai 800px. Skalanya = 5.
            captureScale = bgImage.naturalWidth / frameWidth;
        }

        html2canvas(document.getElementById('photoFrame'), {
            useCORS: true,       // CRITICAL for Leaflet tiles
            allowTaint: false,
            scale: captureScale, // Skala proporsional resolusi asli
            logging: false,
            backgroundColor: '#000000'
        }).then(canvas => {
            const link = document.createElement('a');
            link.download = `Timestamp_Camera_${Date.now()}.jpg`;
            link.href = canvas.toDataURL('image/jpeg', 0.9);
            link.click();

            downloadBtn.textContent = originalText;
            downloadBtn.disabled = false;
        }).catch(err => {
            alert("Terjadi kesalahan saat memproses gambar.");
            console.error(err);
            downloadBtn.textContent = originalText;
            downloadBtn.disabled = false;
        });
    }, 500); // 500ms delay to ensure map reflows properly
});


// Kickoff
init();
