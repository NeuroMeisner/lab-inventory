import { Box } from '@mui/material'

/** Ответ ts_headline помечает совпадения ⟦…⟧ — безопасно превращаем их в подсветку. */
export default function Snippet({ text }: { text: string }) {
  const parts = text.split(/⟦|⟧/)
  return (
    <Box
      component="p"
      sx={{
        m: 0, mt: 0.75, fontSize: 13.5, lineHeight: 1.6, color: 'text.secondary',
        borderLeft: '3px solid', borderColor: 'secondary.main', pl: 1.25,
        bgcolor: 'rgba(173,20,87,0.05)', borderRadius: 1, py: 0.75, pr: 1,
      }}
    >
      {parts.map((chunk, i) =>
        i % 2 === 1 ? (
          <Box
            key={i} component="mark"
            sx={{ bgcolor: 'secondary.main', color: '#fff', px: 0.4, borderRadius: 0.5, fontWeight: 700 }}
          >
            {chunk}
          </Box>
        ) : (
          <span key={i}>{chunk}</span>
        ),
      )}
    </Box>
  )
}