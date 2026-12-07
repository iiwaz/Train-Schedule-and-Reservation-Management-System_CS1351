import React from "react";


// ----------------- QR code and logo sources -----------------
const QR_SRC = (ticketId: string) => {
  return `data:image/webp;base64,UklGRpQCAABXRUJQVlA4WAoAAAAIAAAAJwEAJwEAVlA4TLMBAAAvJ8FJAB8gJCBTjnkiExKQKcc8kQkJyJRjnsjmP4AV1Q+QI0mSpLS8aAZKoBlzbHdEbvOatH1E9N+B20iKlGMYbRaqZ/EDx0fUbcjtZcIObDIPIHHtA98/y+2LrBm3Nlfmb1X43YW5PklmM4PaeTbYtSHYbzRG65vj6A6ein6Q9L609sduNBRzfYrYmvge3HUm2zrY8b1tm/SA3XsyKCeJcRsgL04EmSdes1kvYBt2dcfVI6nQHYAN3Drp0S0d3Lv3gtUl83ZPM+sC7LL6ELPvO/W1FZihvfNxtbZtwK1sv0eSGGvL75uAbyOsjmac+JJ3HyBb35ZgG9uKIJNWQIaWEHdkP/qtDWTOx+F2ZuMJ6gA7aqwlxBJBTm2AvXiJz43T6toEsjq54+wJT0gbGINM8kq62mTmfeA4aHlnCxpXT44nqgnw8s0DmIhux8FZaQU2RpyLtA6P4SZdwM8+tpSk40Zes1sLSK+oWD3z1JAXWWVXeTxx3rviy3puS0PSg7cD/o0NyNQrbDs4Dm5HBjYUHtNGMN+YMWipZ9Y33Jc/OdK19/8h3aKgtmZgWG5qwGfU7QAARVhJRroAAABFeGlmAABJSSoACAAAAAYAEgEDAAEAAAABAAAAGgEFAAEAAABWAAAAGwEFAAEAAABeAAAAKAEDAAEAAAACAAAAEwIDAAEAAAABAAAAaYcEAAEAAABmAAAAAAAAAC8ZAQDoAwAALxkBAOgDAAAGAACQBwAEAAAAMDIxMAGRBwAEAAAAAQIDAACgBwAEAAAAMDEwMAGgAwABAAAA//8AAAKgBAABAAAAKAEAAAOgBAABAAAAKAEAAAAAAAA=/?size=200x200&data=${ticketId}`;
};

// Logo
const LOGO_SRC = "Imges/logo.png"; 

export interface TicketData {
  passengerName: string;
  passengerEmail: string;
  from: string;
  to: string;
  date: string;
  departureTime: string;
  arrivalTime: string;
  trainNumber: string;
  seatClass: string;
  passengers: number;
  price: number;
  status: string;
}

// ----------------- Load jsPDF dynamically -----------------
async function loadJsPDF(): Promise<any> {
  if ((window as any).jspdf) return (window as any).jspdf.jsPDF;
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";
    script.onload = () => resolve((window as any).jspdf.jsPDF);
    script.onerror = reject;
    document.head.appendChild(script);
  });
}

// ----------------- Generate PDF blob -----------------
export async function generateTicketPDF(ticket: TicketData): Promise<Blob> {
  const jsPDF = await loadJsPDF();
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

  // ---- Background ----
  doc.setFillColor(245, 240, 232);
  doc.rect(0, 0, 210, 297, "F");

  // ---- Ticket card ----
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(26, 42, 74);
  doc.setLineWidth(0.6);
  doc.roundedRect(15, 20, 180, 120, 6, 6, "FD");

  // ----------------- Dashed divider -----------------
  doc.setLineDash([3, 2]);
  doc.setDrawColor(192, 207, 224);
  doc.line(68, 20, 68, 140);
  doc.setLineDash([]);

  // ----------------- QR Code -----------------
  try {
    doc.addImage(QR_SRC, "WEBP", 20, 35, 42, 42);
  } catch {}
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(26, 42, 74);
  doc.text("Scan QR at boarding", 41, 86, { align: "center" });

  // ----------------- Logo -----------------
  try {
    doc.addImage(LOGO_SRC, "JPEG", 130, 25, 55, 18);
  } catch {}

  // ----------------- Title (right side) -----------------
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(26, 42, 74);
  // Arabic text via LTR workaround
  doc.text("Train Boarding Pass", 195, 28, { align: "right" });
  doc.setFontSize(8);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(106, 144, 168);
  doc.text("Rihal Train Ticket System", 195, 34, { align: "right" });

  // ----------------- Horizontal rule -----------------
  doc.setDrawColor(26, 42, 74);
  doc.setLineWidth(0.8);
  doc.line(72, 50, 193, 50);

  // ----------------- Fields grid -----------------
  const fields = [
    { label: "Passenger Name",   value: ticket.passengerName },
    { label: "Train Number",     value: ticket.trainNumber },
    { label: "From",             value: ticket.from },
    { label: "To",               value: ticket.to },
    { label: "Travel Date",      value: ticket.date },
    { label: "Departure / Arr.", value: ticket.departureTime + " - " + ticket.arrivalTime },
    { label: "Seat Class",       value: ticket.seatClass },
    { label: "Passengers",       value: String(ticket.passengers) },
  ];

  const colW  = 60;
  const rowH  = 16;
  const startX = 74;
  const startY = 56;

  fields.forEach((f, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x   = startX + col * (colW + 4);
    const y   = startY + row * rowH;

    // Box
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(208, 220, 232);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, y, colW, rowH - 2, 2, 2, "FD");

    // Label
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(26, 42, 74);
    doc.text(f.label, x + 3, y + 4.5);

    // Value
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(26, 42, 74);
    doc.text(String(f.value), x + 3, y + 10);
  });

  // ----------------- Total Price (highlighted) -----------------
  const priceX = startX;
  const priceY = startY + 4 * rowH;
  doc.setFillColor(26, 42, 74);
  doc.setDrawColor(26, 42, 74);
  doc.roundedRect(priceX, priceY, colW * 2 + 4, rowH - 2, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(148, 180, 193);
  doc.text("Total Price", priceX + 3, priceY + 5);
  doc.setFontSize(13);
  doc.setTextColor(255, 255, 255);
  doc.text(ticket.price + " SAR", priceX + (colW * 2 + 4) / 2, priceY + 11.5, { align: "center" });

  // ----------------- Footer -----------------
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(106, 144, 168);
  doc.text(
    "Thank you for using Rihal Train Booking System  •  www.rihal.com",
    105, 155, { align: "center" }
  );

  return doc.output("blob");
}

// ----------------- Download PDF locally -----------------
export async function downloadTicketPDF(ticket: TicketData): Promise<void> {
  const blob = await generateTicketPDF(ticket);
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href     = url;
  a.download = `ticket-${ticket.trainNumber}-${ticket.passengerName}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}

// ----------------- Print ticket in new window -----------------
export function printTicket(ticket: TicketData): void {
  const html = buildTicketHTML(ticket);
  const win  = window.open("", "_blank", "width=800,height=600");
  if (!win) return;
  win.document.write(html);
  win.document.close();

}

// ----------------- Send via EmailJS (simple text + download PDF) -----------------
export async function sendTicketEmail(ticket: TicketData): Promise<void> {
  const SERVICE_ID  = "service_4tjv3zn";
  const TEMPLATE_ID = "template_2zs90ze";
  const PUBLIC_KEY  = "_MhZkMrmPp3l597rf";

  if (!(window as any).emailjs) {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/@emailjs/browser@4/dist/email.min.js";
      script.onload = () => { (window as any).emailjs.init(PUBLIC_KEY); resolve(); };
      script.onerror = reject;
      document.head.appendChild(script);
    });
  } else {
    (window as any).emailjs.init(PUBLIC_KEY);
  }

  // Send simple confirmation email
  await (window as any).emailjs.send(SERVICE_ID, TEMPLATE_ID, {
    to_email:       ticket.passengerEmail,
    to_name:        ticket.passengerName,
    train_number:   ticket.trainNumber,
    from_station:   ticket.from,
    to_station:     ticket.to,
    travel_date:    ticket.date,
    departure_time: ticket.departureTime,
    arrival_time:   ticket.arrivalTime,
    seat_class:     ticket.seatClass,
    passengers:     String(ticket.passengers),
    total_price:    ticket.price + " SAR",
  });

}

// ----------------- HTML ticket (for print fallback) -----------------
function buildTicketHTML(ticket: TicketData): string {
  return `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
<meta charset="UTF-8"/>
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family:'Segoe UI',Arial,sans-serif; background:#f5f0e8; display:flex; flex-direction:column; align-items:center; justify-content:center; min-height:100vh; padding:40px 20px; }
  .ticket { background:#fff; border:2px solid #1a2a4a; border-radius:16px; width:680px; max-width:100%; display:flex; overflow:hidden; box-shadow:0 8px 32px rgba(0,0,0,0.12); }
  .stub { width:200px; flex-shrink:0; border-left:2px dashed #c0cfe0; display:flex; flex-direction:column; align-items:center; justify-content:center; padding:28px 16px; background:#f8fafc; }
  .stub img.qr { width:130px; height:130px; border:2px solid #1a2a4a; border-radius:8px; padding:6px; background:#fff; }
  .stub-note { margin-top:14px; font-size:12px; color:#1a2a4a; font-weight:700; text-align:center; line-height:1.5; }
  .body { flex:1; padding:24px 28px; }
  .body-header { display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:12px; }
  .body-header img.logo { width:90px; height:auto; }
  .body-title h1 { font-size:22px; font-weight:900; color:#1a2a4a; line-height:1.2; text-align:right; }
  .body-title p { font-size:12px; color:#6a90a8; margin-top:2px; text-align:right; }
  hr { border:none; border-top:2px solid #1a2a4a; margin:10px 0 16px; }
  .fields { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
  .field { border:1px solid #d0dce8; border-radius:8px; padding:10px 14px; }
  .field.highlight { background:#1a2a4a; color:#fff; }
  .field-label { font-size:12px; font-weight:700; color:#1a2a4a; margin-bottom:4px; }
  .field.highlight .field-label { color:#94b4c1; }
  .field-value { font-size:15px; font-weight:600; color:#1a2a4a; }
  .field.highlight .field-value { color:#fff; font-size:18px; }
  .footer { margin-top:28px; text-align:center; font-size:12px; color:#6a90a8; }
  @media print { body { background:#fff; padding:0; } @page { margin:1cm; } }
</style>
</head>
<body>
  <div class="ticket">
    <div class="stub">
      <img src="data:image/webp;base64,UklGRpQCAABXRUJQVlA4WAoAAAAIAAAAJwEAJwEAVlA4TLMBAAAvJ8FJAB8gJCBTjnkiExKQKcc8kQkJyJRjnsjmP4AV1Q+QI0mSpLS8aAZKoBlzbHdEbvOatH1E9N+B20iKlGMYbRaqZ/EDx0fUbcjtZcIObDIPIHHtA98/y+2LrBm3Nlfmb1X43YW5PklmM4PaeTbYtSHYbzRG65vj6A6ein6Q9L609sduNBRzfYrYmvge3HUm2zrY8b1tm/SA3XsyKCeJcRsgL04EmSdes1kvYBt2dcfVI6nQHYAN3Drp0S0d3Lv3gtUl83ZPM+sC7LL6ELPvO/W1FZihvfNxtbZtwK1sv0eSGGvL75uAbyOsjmac+JJ3HyBb35ZgG9uKIJNWQIaWEHdkP/qtDWTOx+F2ZuMJ6gA7aqwlxBJBTm2AvXiJz43T6toEsjq54+wJT0gbGINM8kq62mTmfeA4aHlnCxpXT44nqgnw8s0DmIhux8FZaQU2RpyLtA6P4SZdwM8+tpSk40Zes1sLSK+oWD3z1JAXWWVXeTxx3rviy3puS0PSg7cD/o0NyNQrbDs4Dm5HBjYUHtNGMN+YMWipZ9Y33Jc/OdK19/8h3aKgtmZgWG5qwGfU7QAARVhJRroAAABFeGlmAABJSSoACAAAAAYAEgEDAAEAAAABAAAAGgEFAAEAAABWAAAAGwEFAAEAAABeAAAAKAEDAAEAAAACAAAAEwIDAAEAAAABAAAAaYcEAAEAAABmAAAAAAAAAC8ZAQDoAwAALxkBAOgDAAAGAACQBwAEAAAAMDIxMAGRBwAEAAAAAQIDAACgBwAEAAAAMDEwMAGgAwABAAAA//8AAAKgBAABAAAAKAEAAAOgBAABAAAAKAEAAAAAAAA=" alt="QR" class="qr"/>
      <div class="stub-note">يرجى مسح الرمز عند<br/>بوابة الصعود</div>
    </div>
    <div class="body">
      <div class="body-header">
        <img src="Imges/logo.png" alt="Rihal" class="logo"/>
        <div class="body-title">
          <h1>تذكرة صعود<br/>القطار</h1>
          <p>نظام رحال لحجز وتأكيد التذاكر</p>
        </div>
      </div>
      <hr/>
      <div class="fields">
        <div class="field"><div class="field-label">اسم الراكب</div><div class="field-value">${ticket.passengerName}</div></div>
        <div class="field"><div class="field-label">القطار</div><div class="field-value">${ticket.trainNumber}</div></div>
        <div class="field"><div class="field-label">من</div><div class="field-value">${ticket.from}</div></div>
        <div class="field"><div class="field-label">إلى</div><div class="field-value">${ticket.to}</div></div>
        <div class="field highlight"><div class="field-label">السعر الكلي</div><div class="field-value">${ticket.price} ريال</div></div>
        <div class="field"><div class="field-label">تاريخ الحجز</div><div class="field-value">${ticket.date}</div></div>
      </div>
    </div>
  </div>
  <div class="footer">شكراً لكم لاستخدام نظام رحال لحجز التذاكر • www.rihal.com</div>
</body>
</html>`;
}