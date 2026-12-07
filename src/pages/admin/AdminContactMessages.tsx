import { useMemo, useRef, useState } from 'react';
import { Eye, Inbox, Loader2, Mail, RefreshCw, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  AdminDataTable,
  type AdminDataTableColumn,
} from '@/components/admin/AdminDataTable';
import { useAdminContactMessages } from '@/hooks/admin/useAdminContactMessages';
import {
  CONTACT_MESSAGE_STATUSES,
  fetchContactMessageDetails,
  type ContactMessageDetail,
  type ContactMessageListItem,
  type ContactMessageStatus,
} from '@/services/adminContactMessagesApi';
import { useAuth } from '@/context/AuthContext';
import { canSuperAdmin } from '@/lib/rbac';
import { handleSupabaseError } from '@/lib/supabaseErrorHandler';

const STATUS_LABELS: Record<string, string> = {
  new: 'Nouveau',
  read: 'Lu',
  replied: 'Répondu',
  resolved: 'Résolu',
};

const SUBJECT_LABELS: Record<string, string> = {
  support: 'Support client',
  product: 'Question produit',
  partnership: 'Partenariat',
  wholesale: 'Vente en gros',
  repair: 'Réparation / restauration',
  other: 'Autre demande',
};

function statusLabel(status: string | null) {
  return STATUS_LABELS[status ?? 'new'] ?? status ?? 'Nouveau';
}

function subjectLabel(subject: string) {
  return SUBJECT_LABELS[subject] ?? subject;
}

function formatDate(value: string | null) {
  if (!value) return 'Date inconnue';
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

const AdminContactMessages = () => {
  const { role } = useAuth();
  const canUpdateStatus = canSuperAdmin(role);
  const {
    messages,
    isLoading,
    error,
    refresh,
    isRefreshing,
    hasMore,
    loadMore,
    isLoadingMore,
    updateStatus,
    isUpdatingStatus,
  } = useAdminContactMessages();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedMessage, setSelectedMessage] =
    useState<ContactMessageListItem | null>(null);
  const [detail, setDetail] = useState<ContactMessageDetail | null>(null);
  const [detailError, setDetailError] = useState<unknown>(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  const detailRequest = useRef(0);

  const filteredMessages = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase('fr');
    return messages.filter((message) => {
      if (
        statusFilter !== 'all' &&
        (message.status ?? 'new') !== statusFilter
      ) {
        return false;
      }
      if (!query) return true;
      return [
        message.first_name_masked,
        message.last_name_masked,
        message.masked_email,
        message.company,
        message.subject,
        subjectLabel(message.subject),
        message.message_preview,
      ].some((value) => value?.toLocaleLowerCase('fr').includes(query));
    });
  }, [messages, searchQuery, statusFilter]);

  const closeDetail = () => {
    detailRequest.current += 1;
    setSelectedMessage(null);
    setDetail(null);
    setDetailError(null);
    setIsDetailLoading(false);
  };

  const openDetail = async (message: ContactMessageListItem) => {
    const requestId = ++detailRequest.current;
    setSelectedMessage(message);
    setDetail(null);
    setDetailError(null);
    setIsDetailLoading(true);
    try {
      const result = await fetchContactMessageDetails(message.id);
      if (detailRequest.current === requestId) setDetail(result);
    } catch (caughtError) {
      if (detailRequest.current === requestId) {
        setDetailError(caughtError);
        handleSupabaseError(caughtError, 'AdminContactMessages.detail');
      }
    } finally {
      if (detailRequest.current === requestId) setIsDetailLoading(false);
    }
  };

  const handleStatusChange = async (status: ContactMessageStatus) => {
    if (!detail || !canUpdateStatus) return;
    try {
      await updateStatus({ messageId: detail.id, status });
      setDetail((current) => (current ? { ...current, status } : current));
      setSelectedMessage((current) =>
        current ? { ...current, status } : current
      );
      toast.success(`Message marqué comme « ${statusLabel(status)} »`);
    } catch {
      // Le hook affiche l'erreur de mutation.
    }
  };

  const columns: AdminDataTableColumn<ContactMessageListItem>[] = [
    {
      id: 'date',
      header: 'Reçu le',
      sortAccessor: (message) => message.created_at,
      cell: (message) => (
        <span className="whitespace-nowrap text-sm text-muted-foreground">
          {formatDate(message.created_at)}
        </span>
      ),
    },
    {
      id: 'sender',
      header: 'Expéditeur',
      sortAccessor: (message) => message.last_name_masked,
      cell: (message) => (
        <div className="min-w-44">
          <p className="font-medium text-foreground">
            {message.first_name_masked} {message.last_name_masked}
          </p>
          <p className="text-sm text-muted-foreground">
            {message.masked_email}
          </p>
        </div>
      ),
    },
    {
      id: 'subject',
      header: 'Sujet',
      sortAccessor: (message) => subjectLabel(message.subject),
      cell: (message) => subjectLabel(message.subject),
    },
    {
      id: 'preview',
      header: 'Aperçu',
      cell: (message) => (
        <p className="max-w-md truncate text-sm text-muted-foreground">
          {message.message_preview}
        </p>
      ),
    },
    {
      id: 'status',
      header: 'Statut',
      sortAccessor: (message) => statusLabel(message.status),
      cell: (message) => (
        <Badge variant={message.status === 'new' ? 'default' : 'secondary'}>
          {statusLabel(message.status)}
        </Badge>
      ),
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      cell: (message) => (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Consulter le message reçu le ${formatDate(message.created_at)}`}
          onClick={(event) => {
            event.stopPropagation();
            void openDetail(message);
          }}
        >
          <Eye className="mr-2 h-4 w-4" aria-hidden="true" />
          Consulter
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="font-serif text-3xl font-bold text-foreground">
            Messages de contact
          </h1>
          <p className="mt-2 text-muted-foreground">
            Consultez les demandes envoyées depuis le formulaire public.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => void refresh()}
          disabled={isRefreshing}
        >
          <RefreshCw
            className={`mr-2 h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          Actualiser
        </Button>
      </div>

      <Card>
        <CardContent className="flex flex-col gap-4 p-4 md:flex-row md:items-end">
          <div className="flex-1 space-y-2">
            <Label htmlFor="contact-message-search">Rechercher</Label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="contact-message-search"
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Nom masqué, sujet ou contenu…"
                className="min-h-12 pl-10 text-base"
              />
            </div>
          </div>
          <div className="w-full space-y-2 md:w-56">
            <Label htmlFor="contact-message-status-filter">Statut</Label>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger
                id="contact-message-status-filter"
                className="min-h-12"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tous les statuts</SelectItem>
                {CONTACT_MESSAGE_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {statusLabel(status)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <p className="text-sm text-muted-foreground" aria-live="polite">
        {filteredMessages.length} message
        {filteredMessages.length > 1 ? 's' : ''} affiché
        {filteredMessages.length > 1 ? 's' : ''} sur {messages.length} chargé
        {messages.length > 1 ? 's' : ''}
      </p>

      <div className="overflow-x-auto">
        <div className="min-w-[900px]">
          <AdminDataTable
            data={filteredMessages}
            columns={columns}
            getRowId={(message) => message.id}
            isLoading={isLoading}
            error={error}
            onRetry={() => void refresh()}
            emptyMessage={
              messages.length === 0
                ? 'Aucun message reçu pour le moment'
                : 'Aucun message ne correspond à ces filtres'
            }
            initialSort={{ columnId: 'date', direction: 'desc' }}
            onRowClick={(message) => void openDetail(message)}
            selectedRowId={selectedMessage?.id}
            pagination={{ mode: 'internal', itemsPerPage: 10 }}
          />
        </div>
      </div>

      {hasMore && (
        <div className="flex justify-center">
          <Button
            type="button"
            variant="outline"
            onClick={() => void loadMore()}
            disabled={isLoadingMore}
          >
            {isLoadingMore && (
              <Loader2
                className="mr-2 h-4 w-4 animate-spin"
                aria-hidden="true"
              />
            )}
            Charger les 100 messages suivants
          </Button>
        </div>
      )}

      <Dialog
        open={selectedMessage !== null}
        onOpenChange={(open) => {
          if (!open) closeDetail();
        }}
      >
        <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Message de contact</DialogTitle>
            <DialogDescription>
              {formatDate(
                detail?.created_at ?? selectedMessage?.created_at ?? null
              )}
            </DialogDescription>
          </DialogHeader>

          {isDetailLoading ? (
            <div className="space-y-4" aria-label="Chargement du message">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-48 w-full" />
            </div>
          ) : detailError ? (
            <div className="space-y-4 rounded-lg border border-destructive/30 p-4">
              <p className="text-sm text-muted-foreground">
                Le message complet n’a pas pu être chargé.
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  selectedMessage && void openDetail(selectedMessage)
                }
              >
                Réessayer
              </Button>
            </div>
          ) : detail ? (
            <div className="space-y-6">
              <dl className="grid gap-4 rounded-lg bg-muted/50 p-4 sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Nom
                  </dt>
                  <dd className="mt-1 font-medium">
                    {detail.first_name} {detail.last_name}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Sujet
                  </dt>
                  <dd className="mt-1">{subjectLabel(detail.subject)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    E-mail
                  </dt>
                  <dd className="mt-1 break-all">
                    <a
                      href={`mailto:${detail.email}`}
                      className="inline-flex min-h-12 items-center text-primary underline underline-offset-4"
                    >
                      <Mail className="mr-2 h-4 w-4" aria-hidden="true" />
                      {detail.email}
                    </a>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Téléphone
                  </dt>
                  <dd className="mt-1">{detail.phone || 'Non renseigné'}</dd>
                </div>
                {detail.company && (
                  <div className="sm:col-span-2">
                    <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Société
                    </dt>
                    <dd className="mt-1">{detail.company}</dd>
                  </div>
                )}
              </dl>

              <div>
                <h2 className="mb-2 text-sm font-semibold">Message</h2>
                <p className="whitespace-pre-wrap rounded-lg border border-border p-4 text-sm leading-6 text-foreground">
                  {detail.message}
                </p>
              </div>

              {canUpdateStatus ? (
                <div className="space-y-2">
                  <Label htmlFor="contact-message-detail-status">
                    Statut du message
                  </Label>
                  <Select
                    value={detail.status ?? 'new'}
                    onValueChange={(value) =>
                      void handleStatusChange(value as ContactMessageStatus)
                    }
                    disabled={isUpdatingStatus}
                  >
                    <SelectTrigger
                      id="contact-message-detail-status"
                      className="min-h-12"
                      aria-busy={isUpdatingStatus}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CONTACT_MESSAGE_STATUSES.map((status) => (
                        <SelectItem key={status} value={status}>
                          {statusLabel(status)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <div className="flex items-center gap-3">
                  <span className="text-sm text-muted-foreground">
                    Statut :
                  </span>
                  <Badge variant="secondary">
                    {statusLabel(detail.status)}
                  </Badge>
                </div>
              )}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <div className="flex items-start gap-2 text-xs text-muted-foreground">
        <Inbox className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          La liste masque les coordonnées. L’ouverture d’un message complet est
          réservée aux administrateurs et journalisée côté serveur.
        </p>
      </div>
    </div>
  );
};

export default AdminContactMessages;
