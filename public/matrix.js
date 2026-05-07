// public/matrix.js
document.addEventListener("DOMContentLoaded", () => {
    const canvas = document.getElementById('matrix-wave');
    if (!canvas) return; // Если холста нет, скрипт просто спит
    
    const ctx = canvas.getContext('2d');
    let width, height;

    function resize() {
        width = canvas.width = window.innerWidth;
        height = canvas.height = window.innerHeight;
    }
    window.addEventListener('resize', resize);
    resize();

    const gridSize = 40; 
    const waveSpeed = 0.002; 
    const waveLength = 0.03; 

    function draw() {
        ctx.fillStyle = 'rgba(13, 13, 13, 0.3)';
        ctx.fillRect(0, 0, width, height);

        const time = Date.now() * waveSpeed;

        for (let x = 0; x < width; x += gridSize) {
            for (let y = 0; y < height; y += gridSize) {
                const wave = Math.sin(x * waveLength + y * waveLength + time);
                let level = Math.floor((wave + 1) * 2); 
                const offsetY = level * 3;
                const opacity = 0.05 + (level * 0.05); 

                ctx.strokeStyle = `rgba(184, 115, 51, ${opacity})`;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.rect(x, y - offsetY, gridSize, gridSize);
                ctx.stroke();

                if (level > 1) {
                    ctx.fillStyle = `rgba(225, 193, 110, ${opacity * 0.8})`; 
                    ctx.fillRect(x, y - offsetY, gridSize, 2);
                }
            }
        }
        requestAnimationFrame(draw);
    }
    
    draw();
});